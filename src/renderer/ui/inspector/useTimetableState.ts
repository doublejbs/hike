import type { ChangeEvent, KeyboardEvent } from 'react';
import { useState } from 'react';
import { HikingPace } from '@shared/model/HikingPace';
import { PackWeight } from '@shared/model/PackWeight';
import {
  MAX_REST_MINUTES_PER_HOUR,
  MAX_STAY_MINUTES,
  MIN_REST_MINUTES_PER_HOUR,
  MIN_STAY_MINUTES,
  resizeStayMinutes,
} from '@shared/domain/route/TimetableSettingsRules';
import type { LatestDepartureDisplayMode } from '@renderer/model/LatestDepartureDisplayMode';
import { useRouteStore } from '@renderer/state/RouteStore';
import { formatClock, formatClockWithDayOffset, formatDayOffset, formatDistance, formatDuration } from '@renderer/util/Format';
import type { RouteSchedule } from '@renderer/util/RouteSchedule';
import { describeLatestDeparture, isMultiDayTimetable } from '@renderer/util/RouteSchedule';
import type { TimetableDayGroup, TimetableDraft } from '@renderer/util/TimetableDisplay';
import {
  describeLatestDepartureBasis,
  describeLatestDepartureImpossibleDetail,
  formatPauseBreakdown,
  formatTripDays,
  groupTimetableRowsByDay,
  labelTimetableRow,
  parseMinutesDraft,
  resolveLatestDepartureMode,
  resolveTimetableDraft,
} from '@renderer/util/TimetableDisplay';
import { useTimetableOvernightState } from './useTimetableOvernightState';

/** 세 단 선택의 항목 */
export interface TimetableOption<T> {
  value: T;
  label: string;
}

/** 시간표 한 줄의 표시 값 */
export interface TimetableRowDisplay {
  index: number;
  label: string;
  arrival: string;
  departure: string;
  distance: string;
  /** 머묾 입력 칸에 보일 문자열 (입력 중이면 draft) */
  stayInput: string;
  /** 머묾 입력은 중간 경유점만 (숙박 지점은 머묾 대신 다음 날 출발 시각) */
  isStayEditable: boolean;
  isStart: boolean;
  isEnd: boolean;
  /** 이 경유점에 도착하는 일차 (F30) */
  day: number;
  /** 숙박 지점인지 (다일 산행이 잠겼으면 늘 false) */
  isOvernight: boolean;
  /** 숙박 토글을 보일지 (중간 경유점 + 다일 산행 열림) */
  isOvernightEditable: boolean;
  /** 숙박 자리에 잠금 표시를 할지 (중간 경유점 + 다일 산행 잠김) */
  isOvernightLocked: boolean;
  /** 다음 날 출발 시각 입력 값 "HH:mm" */
  overnightInput: string;
}

/** 일차별로 묶은 시간표 행 (숙박이 없으면 머리 행 없는 한 묶음) */
export type TimetableRowGroupDisplay = TimetableDayGroup<TimetableRowDisplay>;

/** 요약 표시 값 */
export interface TimetableSummaryDisplay {
  /** 숙박이 있어 여러 날인지 — KPI를 "전체 일정 / 걷는 시간 / 도착 예정"으로 바꾼다 (F30) */
  isMultiDay: boolean;
  /** 전체 일정 일수 ("2일") */
  tripDays: string;
  /** 이동 + 휴식 + 머묾 (숙박 대기 제외) */
  total: string;
  moving: string;
  arrival: string;
  /** 도착 예정이 출발일과 다른 날이면 "+1일" 등 (KPI 단위 자리). 같은 날이면 undefined */
  arrivalDayOffset: string | undefined;
  /** 휴식·머묾 내역 (요약 아래 한 줄) */
  pauseBreakdown: string;
  latestDepartureMode: LatestDepartureDisplayMode;
  /** "늦어도 HH:mm 출발" 또는 하루 안에 마칠 수 없다는 문구 (숨김이면 빈 문자열) */
  latestDepartureText: string;
  latestDepartureBasis: string;
  latestDepartureImpossibleDetail: string;
}

interface Params {
  /** 경로 탭에서 한 번 계산한 일정 */
  schedule: RouteSchedule;
  isTimetableAvailable: boolean;
}

const PACE_OPTIONS: TimetableOption<HikingPace>[] = [
  { value: HikingPace.SLOW, label: '느림' },
  { value: HikingPace.NORMAL, label: '보통' },
  { value: HikingPace.FAST, label: '빠름' },
];

const PACK_OPTIONS: TimetableOption<PackWeight>[] = [
  { value: PackWeight.LIGHT, label: '가벼움' },
  { value: PackWeight.MEDIUM, label: '보통' },
  { value: PackWeight.HEAVY, label: '무거움' },
];

const EMPTY_TEXT = '—';
const COMMIT_KEY = 'Enter';

/**
 * 경로 탭 "산행 시간표" 섹션 (F27-D): 설정 줄·시간표·요약, 잠긴 계정이면 잠금 뷰.
 * 숙박(F30)이 있으면 표를 일차별로 묶고, 요약을 전체 일정 기준으로 바꾼다.
 * 휴식·머묾 숫자 입력은 입력 중 문자열(draft)을 들고 있다가 blur·Enter 때 정규화해 반영한다.
 * draft는 시작할 때의 기준(설정·경유점·잠금)과 함께 들고, 기준이 바뀌면 버린다(같은 인덱스의 다른 경유점에 반영되지 않게)
 */
export const useTimetableState = ({ schedule, isTimetableAvailable }: Params) => {
  const settings = useRouteStore((state) => state.timetable);
  const waypoints = useRouteStore((state) => state.waypoints);
  const hasRoute = useRouteStore((state) => state.legStats.length > 0);
  const departure = useRouteStore((state) => state.departure);
  const setTimetable = useRouteStore((state) => state.setTimetable);
  const [storedDraft, setStoredDraft] = useState<TimetableDraft | null>(null);
  const draft = resolveTimetableDraft(storedDraft, { settings, waypoints, isAvailable: isTimetableAvailable });
  const { timetable, latestDeparture } = schedule;
  const lastIndex = (timetable?.rows.length ?? 0) - 1;
  const departureDate = new Date(departure);
  const isMultiDay = isMultiDayTimetable(timetable);
  const {
    isMultiDayAvailable,
    overnightLockLabel,
    readOvernightInput,
    handleOvernightToggle,
    handleOvernightTimeChange,
    handleOvernightLockClick,
  } = useTimetableOvernightState({ settings, waypointCount: waypoints.length });

  const formatRowClock = (iso: string | null): string =>
    iso ? formatClockWithDayOffset(new Date(iso), departureDate) : EMPTY_TEXT;

  const rows: TimetableRowDisplay[] = (timetable?.rows ?? []).map((row) => {
    const isMiddle = row.index > 0 && row.index < lastIndex;

    return {
      index: row.index,
      label: labelTimetableRow(row.index, lastIndex),
      arrival: formatRowClock(row.arrival),
      departure: formatRowClock(row.departure),
      distance: formatDistance(row.cumulativeDistance),
      stayInput: draft.stays[row.index] ?? String(row.stayMinutes),
      isStayEditable: isMiddle && !row.isOvernight,
      isStart: row.index === 0,
      isEnd: row.index === lastIndex,
      day: row.day,
      isOvernight: row.isOvernight,
      isOvernightEditable: isMiddle && isMultiDayAvailable,
      isOvernightLocked: isMiddle && !isMultiDayAvailable,
      overnightInput: readOvernightInput(row.index),
    };
  });

  const groups: TimetableRowGroupDisplay[] = groupTimetableRowsByDay(
    rows,
    timetable?.days ?? [],
    schedule.daySunsets,
  );

  const finalArrival = timetable?.rows.at(-1)?.arrival ?? null;
  const finalArrivalDate = finalArrival ? new Date(finalArrival) : null;

  const summary: TimetableSummaryDisplay | null = timetable
    ? {
        isMultiDay,
        tripDays: formatTripDays(timetable.days.length),
        total: formatDuration(timetable.totals.activeSeconds),
        moving: formatDuration(timetable.totals.movingSeconds),
        arrival: finalArrivalDate ? formatClock(finalArrivalDate) : EMPTY_TEXT,
        arrivalDayOffset: (finalArrivalDate && formatDayOffset(finalArrivalDate, departureDate)) || undefined,
        pauseBreakdown: formatPauseBreakdown(timetable.totals),
        latestDepartureMode: resolveLatestDepartureMode(latestDeparture),
        latestDepartureText: describeLatestDeparture(latestDeparture, departureDate) ?? '',
        latestDepartureBasis: describeLatestDepartureBasis(isMultiDay),
        latestDepartureImpossibleDetail: describeLatestDepartureImpossibleDetail(isMultiDay),
      }
    : null;

  const commitRest = () => {
    if (draft.rest === null) {
      return;
    }

    const restMinutesPerHour = parseMinutesDraft(
      draft.rest,
      settings.restMinutesPerHour,
      MIN_REST_MINUTES_PER_HOUR,
      MAX_REST_MINUTES_PER_HOUR,
    );

    setStoredDraft({ ...draft, rest: null });
    setTimetable({ ...settings, restMinutesPerHour });
  };

  const commitStay = (index: number) => {
    const stayDraft = draft.stays[index];

    if (stayDraft === undefined) {
      return;
    }

    const otherStays = Object.fromEntries(Object.entries(draft.stays).filter(([key]) => Number(key) !== index));
    const stayMinutes = resizeStayMinutes(settings.stayMinutes, waypoints.length);

    setStoredDraft({ ...draft, stays: otherStays });

    if (index <= 0 || index >= stayMinutes.length - 1) {
      return;
    }

    stayMinutes[index] = parseMinutesDraft(stayDraft, stayMinutes[index] ?? 0, MIN_STAY_MINUTES, MAX_STAY_MINUTES);
    setTimetable({ ...settings, stayMinutes });
  };

  const handlePaceChange = (pace: HikingPace) => {
    setTimetable({ ...settings, pace });
  };

  const handlePackChange = (pack: PackWeight) => {
    setTimetable({ ...settings, pack });
  };

  const handleRestChange = (event: ChangeEvent<HTMLInputElement>) => {
    setStoredDraft({ ...draft, rest: event.target.value });
  };

  const handleRestBlur = () => {
    commitRest();
  };

  const handleRestKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === COMMIT_KEY) {
      commitRest();
    }
  };

  const handleStayChange = (index: number, event: ChangeEvent<HTMLInputElement>) => {
    setStoredDraft({ ...draft, stays: { ...draft.stays, [index]: event.target.value } });
  };

  const handleStayBlur = (index: number) => {
    commitStay(index);
  };

  const handleStayKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === COMMIT_KEY) {
      commitStay(index);
    }
  };

  return {
    hasRoute,
    isAvailable: isTimetableAvailable,
    pace: settings.pace,
    pack: settings.pack,
    restInput: draft.rest ?? String(settings.restMinutesPerHour),
    paceOptions: PACE_OPTIONS,
    packOptions: PACK_OPTIONS,
    groups,
    hasRows: rows.length > 0,
    overnightLockLabel,
    summary,
    handlePaceChange,
    handlePackChange,
    handleRestChange,
    handleRestBlur,
    handleRestKeyDown,
    handleStayChange,
    handleStayBlur,
    handleStayKeyDown,
    handleOvernightToggle,
    handleOvernightTimeChange,
    handleOvernightLockClick,
  };
};
