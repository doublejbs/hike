import type { TimetableDay, TimetableTotals } from '@shared/model/Timetable';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import type { DaySunsetCheck, LatestDeparture } from '@shared/domain/route/TimetableDaylight';
import { SUNSET_BUFFER_MINUTES } from '@shared/domain/route/TimetableDaylight';
import { LatestDepartureDisplayMode } from '@renderer/model/LatestDepartureDisplayMode';
import { formatClock, formatDistance, formatDuration } from './Format';

/** "늦어도 출발" 옆에 붙는 기준 문구 (F27-D) */
export const LATEST_DEPARTURE_BASIS_TEXT = `일몰 ${SUNSET_BUFFER_MINUTES}분 전 도착 기준`;

/** 해가 떠 있는 동안 마칠 수 없을 때의 경고 본문 (F27-D) */
export const LATEST_DEPARTURE_IMPOSSIBLE_DETAIL = `일몰 ${SUNSET_BUFFER_MINUTES}분 전까지 마치려면 일출 전에 출발해야 합니다. 경로를 나누거나 머무는 시간을 줄여 보세요.`;

/** 시간표 행 라벨: 처음은 "출발", 끝은 "도착", 사이는 "경유" (번호는 배지에 이미 있다) */
export const labelTimetableRow = (index: number, lastIndex: number): string => {
  if (index === 0) {
    return '출발';
  }

  if (index === lastIndex) {
    return '도착';
  }

  return '경유';
};

/** 요약 아래 한 줄: "휴식 1h 20m · 머묾 30m" (KPI 셀에 넣으면 잘리므로 따로 보인다) */
export const formatPauseBreakdown = (totals: TimetableTotals): string =>
  `휴식 ${formatDuration(totals.restSeconds)} · 머묾 ${formatDuration(totals.staySeconds)}`;

/** 일몰 역산 결과 → "늦어도 출발" 표시 방식 */
export const resolveLatestDepartureMode = (latest: LatestDeparture | null): LatestDepartureDisplayMode => {
  if (!latest) {
    return LatestDepartureDisplayMode.HIDDEN;
  }

  return latest.canFinishInDaylight ? LatestDepartureDisplayMode.AVAILABLE : LatestDepartureDisplayMode.IMPOSSIBLE;
};

/**
 * 분 입력 draft 문자열을 커밋할 값으로 바꾼다 (blur·Enter 때).
 * 빈 값은 최솟값, 숫자가 아니면("-" 등) 이전 값(fallback), 소수는 반올림, 범위 밖은 잘라 쓴다
 */
export const parseMinutesDraft = (raw: string, fallback: number, min: number, max: number): number => {
  const trimmed = raw.trim();

  if (trimmed === '') {
    return min;
  }

  const value = Number(trimmed);

  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(value)));
};

/** 입력 중 값(draft)을 시작할 때의 기준. 하나라도 참조가 달라지면 그 draft는 다른 경유점·계획의 값이므로 버린다 */
export interface TimetableDraftBase {
  settings: TimetableSettings;
  waypoints: readonly unknown[];
  isAvailable: boolean;
}

/** 휴식·머묾 입력 중 값 (기준과 함께 든다) */
export interface TimetableDraft {
  base: TimetableDraftBase;
  /** 휴식 입력 중 문자열 (입력 중이 아니면 null) */
  rest: string | null;
  /** 경유점 인덱스 → 머묾 입력 중 문자열 */
  stays: Record<number, string>;
}

/** 두 기준이 같은지 (참조 비교) */
export const isSameDraftBase = (left: TimetableDraftBase, right: TimetableDraftBase): boolean =>
  left.settings === right.settings && left.waypoints === right.waypoints && left.isAvailable === right.isAvailable;

/** 들고 있는 draft가 현재 기준과 같으면 그대로, 다르면(계획 불러오기·경유점 변경·잠금 전환 등) 빈 draft */
export const resolveTimetableDraft = (draft: TimetableDraft | null, base: TimetableDraftBase): TimetableDraft => {
  if (draft && isSameDraftBase(draft.base, base)) {
    return draft;
  }

  return { base, rest: null, stays: {} };
};

/** 다일 산행에서 일조·늦어도 출발이 1일차 기준임을 밝히는 문구 (F30) */
export const FIRST_DAY_BASIS_TEXT = '1일차 기준';

/** 그 날 도착이 일몰보다 늦을 때의 경고 (F30) */
export const DAY_AFTER_SUNSET_TEXT = '일몰 후 도착';

/** 다일 산행이 잠겼을 때 숙박 자리의 안내 (F30-D) */
export const MULTI_DAY_LOCK_TEXT = '다일 산행 계획은 Plus 기능입니다';

/** 숙박 잠금 버튼의 스크린리더 안내: "다일 산행 계획은 Plus 기능입니다 — 구독 화면 열기" */
export const describeOvernightLockLabel = (openActionLabel: string): string =>
  `${MULTI_DAY_LOCK_TEXT} — ${openActionLabel}`;

/** 시간표 기준 소요 시간에 휴식·머묾이 들어 있음을 밝히는 표기 (F27-C) */
const INCLUDES_BREAKS_NOTE = '휴식·머묾 포함';

/** 일차 머리 행: "1일차 · 8.2 km · 5h 10m" (거리·그 날 소요 — 숙박 대기 제외) */
export const formatDayHeader = (day: TimetableDay): string =>
  `${day.day}일차 · ${formatDistance(day.distance)} · ${formatDuration(day.totalSeconds)}`;

/** 전체 일정 일수: "2일" */
export const formatTripDays = (dayCount: number): string => `${dayCount}일`;

/** 그 날 도착이 일몰보다 늦으면 경고 문구, 아니거나 일몰을 구할 수 없으면 null */
export const describeDaySunsetWarning = (check: DaySunsetCheck | null): string | null =>
  check?.arrivesAfterSunset ? DAY_AFTER_SUNSET_TEXT : null;

/** 일몰 경고의 자세한 설명: "일몰 17:20보다 40m 늦게 도착합니다" (경고가 없으면 null) */
export const describeDaySunsetDetail = (check: DaySunsetCheck | null): string | null => {
  if (!check?.arrivesAfterSunset) {
    return null;
  }

  return `일몰 ${formatClock(new Date(check.sunset))}보다 ${formatDuration(-check.marginMinutes * 60)} 늦게 도착합니다`;
};

/** "늦어도 출발" 옆 기준 문구 — 숙박이 있으면 1일차 기준임을 밝힌다 */
export const describeLatestDepartureBasis = (isMultiDay: boolean): string =>
  isMultiDay ? `${FIRST_DAY_BASIS_TEXT} · ${LATEST_DEPARTURE_BASIS_TEXT}` : LATEST_DEPARTURE_BASIS_TEXT;

/** 해가 떠 있는 동안 마칠 수 없을 때의 경고 본문 — 숙박이 있으면 1일차 기준임을 밝힌다 */
export const describeLatestDepartureImpossibleDetail = (isMultiDay: boolean): string =>
  isMultiDay
    ? `${FIRST_DAY_BASIS_TEXT}: ${LATEST_DEPARTURE_IMPOSSIBLE_DETAIL}`
    : LATEST_DEPARTURE_IMPOSSIBLE_DETAIL;

/**
 * 일조 카드 산행 막대 설명 뒤 표기: 시간표 기준이면 "휴식·머묾 포함", 숙박이 있으면 앞에 "1일차 기준"을 붙인다.
 * Tobler 시간이면 null
 */
export const describeDaylightDurationNote = (
  includesBreaks: boolean,
  isFirstDayBasis: boolean,
): string | null => {
  if (!includesBreaks) {
    return null;
  }

  return isFirstDayBasis ? `${FIRST_DAY_BASIS_TEXT} · ${INCLUDES_BREAKS_NOTE}` : INCLUDES_BREAKS_NOTE;
};

/** 일차별로 묶은 시간표 행 */
export interface TimetableDayGroup<T> {
  day: number;
  /** 일차 머리 행 문구 (숙박이 없으면 null — 머리 행을 그리지 않는다) */
  header: string | null;
  /** 일몰 후 도착 경고 (없으면 null) */
  sunsetWarning: string | null;
  sunsetDetail: string | null;
  rows: T[];
}

/**
 * 시간표 행을 도착 일차별로 묶는다 (숙박 지점 행은 도착한 날에 들어간다).
 * 하루뿐이면 머리 행 없이 한 묶음이다
 */
export const groupTimetableRowsByDay = <T extends { day: number }>(
  rows: readonly T[],
  days: readonly TimetableDay[],
  daySunsets: readonly (DaySunsetCheck | null)[],
): TimetableDayGroup<T>[] => {
  if (days.length <= 1) {
    return rows.length > 0
      ? [{ day: 1, header: null, sunsetWarning: null, sunsetDetail: null, rows: [...rows] }]
      : [];
  }

  return days.map((day, position) => {
    const check = daySunsets[position] ?? null;

    return {
      day: day.day,
      header: formatDayHeader(day),
      sunsetWarning: describeDaySunsetWarning(check),
      sunsetDetail: describeDaySunsetDetail(check),
      rows: rows.filter((row) => row.day === day.day),
    };
  });
};
