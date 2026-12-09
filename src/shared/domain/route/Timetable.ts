import type { Timetable, TimetableDay, TimetableRow } from '../../model/Timetable';
import type { TimetableSettings } from '../../model/TimetableSettings';
import { clamp } from '../../util/MathUtil';
import { isValidTimeMs } from '../../util/TimeUtil';
import {
  PACE_MULTIPLIERS,
  PACK_MULTIPLIERS,
  normalizeTimetableSettings,
  parseOvernightTime,
} from './TimetableSettingsRules';

/** 시간표 계산에 쓰는 구간 값 (RouteStats를 그대로 넘겨도 된다) */
export interface TimetableLeg {
  /** Tobler 이동 시간 (초) */
  durationSeconds: number;
  /** 구간 거리 (m) */
  distance: number;
}

export interface TimetableInput {
  legs: readonly TimetableLeg[];
  /** 출발 일시 ISO 8601 */
  departure: string;
  settings: TimetableSettings;
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const MINUTE_MS = 60_000;

/** 계산할 수 없을 때의 빈 결과 */
export const EMPTY_TIMETABLE: Timetable = {
  rows: [],
  days: [],
  totals: { movingSeconds: 0, restSeconds: 0, staySeconds: 0, activeSeconds: 0, elapsedSeconds: 0 },
};

const isValidLeg = (leg: TimetableLeg): boolean =>
  Number.isFinite(leg.durationSeconds) &&
  leg.durationSeconds >= 0 &&
  Number.isFinite(leg.distance) &&
  leg.distance >= 0;

/** 출발 시각 + 경과(초)를 분 단위로 반올림한 시각 (ms) */
const toRoundedMs = (departureMs: number, elapsedSeconds: number): number =>
  Math.round((departureMs + elapsedSeconds * 1000) / MINUTE_MS) * MINUTE_MS;

/** 출발 시각 + 경과(초)를 분 단위로 반올림한 ISO 시각 */
const toRoundedIso = (departureMs: number, elapsedSeconds: number): string =>
  new Date(toRoundedMs(departureMs, elapsedSeconds)).toISOString();

/**
 * 숙박 지점의 다음 날 출발 시각 (ms): 도착한 로컬 날짜 + 1일의 time("HH:mm").
 * 월말·DST는 Date 생성자가 맞춘다 (실행 환경 로컬 시간대 — 시간표 표시 시각과 같은 기준)
 */
export const computeOvernightDepartureMs = (
  arrivalMs: number,
  time: { hours: number; minutes: number },
): number => {
  const arrival = new Date(arrivalMs);

  return new Date(
    arrival.getFullYear(),
    arrival.getMonth(),
    arrival.getDate() + 1,
    time.hours,
    time.minutes,
  ).getTime();
};

/** 한 구간을 걸은 값 (초) */
interface LegStep {
  moving: number;
  rest: number;
  /** 도착한 경유점에서 머문 시간 (숙박 지점·도착점은 0) */
  stay: number;
  distance: number;
}

/** 일차 하나를 모으는 중간 값 */
interface DayAccumulator {
  day: number;
  startIndex: number;
  movingSeconds: number;
  restSeconds: number;
  staySeconds: number;
  distance: number;
}

const startDay = (day: number, startIndex: number): DayAccumulator => ({
  day,
  startIndex,
  movingSeconds: 0,
  restSeconds: 0,
  staySeconds: 0,
  distance: 0,
});

const addStep = (accumulator: DayAccumulator, step: LegStep): void => {
  accumulator.movingSeconds += step.moving;
  accumulator.restSeconds += step.rest;
  accumulator.staySeconds += step.stay;
  accumulator.distance += step.distance;
};

const finishDay = (
  accumulator: DayAccumulator,
  rows: readonly TimetableRow[],
  endIndex: number,
): TimetableDay => ({
  day: accumulator.day,
  startIndex: accumulator.startIndex,
  endIndex,
  departure: rows[accumulator.startIndex]?.departure ?? '',
  arrival: rows[endIndex]?.arrival ?? '',
  distance: accumulator.distance,
  movingSeconds: accumulator.movingSeconds,
  restSeconds: accumulator.restSeconds,
  staySeconds: accumulator.staySeconds,
  totalSeconds: accumulator.movingSeconds + accumulator.restSeconds + accumulator.staySeconds,
});

/**
 * 구간별 Tobler 시간에 페이스·짐 배율을 곱하고, 이동 시간에 비례한 휴식과 중간 경유점의 머무는 시간을 더해
 * 경유점별 도착·출발 시각을 계산한다 (F27-B).
 * 숙박 지점(F30)에서는 머묾을 쓰지 않고 도착한 로컬 날짜 다음 날의 "HH:mm"에 다시 출발하며, 일차별 요약을 함께 낸다.
 * 출발 시각이 유효하지 않거나, 구간이 없거나, 출발 + 전체 경과가 Date 범위를 넘으면 빈 결과
 */
export const buildTimetable = ({ legs, departure, settings }: TimetableInput): Timetable => {
  const departureMs = Date.parse(departure);

  if (legs.length === 0 || !isValidTimeMs(departureMs) || !legs.every(isValidLeg)) {
    return EMPTY_TIMETABLE;
  }

  const lastIndex = legs.length;
  const normalized = normalizeTimetableSettings(settings, lastIndex + 1);
  const multiplier = PACE_MULTIPLIERS[normalized.pace] * PACK_MULTIPLIERS[normalized.pack];
  const overnightAt = (index: number): { hours: number; minutes: number } | null =>
    index === lastIndex ? null : parseOvernightTime(normalized.overnights?.[index]);
  // 숙박 지점의 머묾은 쓰지 않는다 (다음 날 출발 시각이 대신한다)
  const stayMinutesAt = (index: number): number =>
    index === lastIndex || overnightAt(index) ? 0 : (normalized.stayMinutes[index] ?? 0);
  const movingOf = (leg: TimetableLeg): number => leg.durationSeconds * multiplier;
  // 이동 시간에 비례한 연속 값 — 구간 경계에서 끊기지 않는다
  const restOf = (moving: number): number =>
    (moving / SECONDS_PER_HOUR) * normalized.restMinutesPerHour * SECONDS_PER_MINUTE;

  const rows: TimetableRow[] = [
    {
      index: 0,
      arrival: null,
      stayMinutes: 0,
      departure: toRoundedIso(departureMs, 0),
      cumulativeDistance: 0,
      elapsedSeconds: 0,
      departureElapsedSeconds: 0,
      day: 1,
      isOvernight: false,
    },
  ];
  const days: TimetableDay[] = [];
  const totals = startDay(0, 0);
  let current = startDay(1, 0);
  let elapsed = 0;
  let distance = 0;

  for (const [legIndex, leg] of legs.entries()) {
    const index = legIndex + 1;
    const isLast = index === lastIndex;
    const moving = movingOf(leg);
    const rest = restOf(moving);
    const stayMinutes = stayMinutesAt(index);
    const overnight = overnightAt(index);
    const step: LegStep = { moving, rest, stay: stayMinutes * SECONDS_PER_MINUTE, distance: leg.distance };
    const arrivalElapsed = elapsed + moving + rest;

    // 시각 문자열을 만들기 전에 도착·출발이 Date 범위 안인지 본다 (예외를 내지 않고 빈 결과)
    if (!isValidTimeMs(departureMs + arrivalElapsed * 1000)) {
      return EMPTY_TIMETABLE;
    }

    addStep(totals, step);
    addStep(current, step);
    distance += leg.distance;
    elapsed = arrivalElapsed + step.stay;

    if (overnight) {
      // 표시하는 도착 시각(분 반올림)의 로컬 날짜를 기준으로 다음 날 아침 출발한다
      const nextDepartureMs = computeOvernightDepartureMs(
        toRoundedMs(departureMs, arrivalElapsed),
        overnight,
      );

      if (!isValidTimeMs(nextDepartureMs)) {
        return EMPTY_TIMETABLE;
      }

      elapsed = (nextDepartureMs - departureMs) / 1000;
    }

    if (!isLast && !isValidTimeMs(departureMs + elapsed * 1000)) {
      return EMPTY_TIMETABLE;
    }

    rows.push({
      index,
      arrival: toRoundedIso(departureMs, arrivalElapsed),
      stayMinutes,
      departure: isLast ? null : toRoundedIso(departureMs, elapsed),
      cumulativeDistance: distance,
      elapsedSeconds: arrivalElapsed,
      departureElapsedSeconds: isLast ? null : elapsed,
      day: current.day,
      isOvernight: overnight !== null,
    });

    if (overnight || isLast) {
      days.push(finishDay(current, rows, index));
      current = startDay(current.day + 1, index);
    }
  }

  const activeSeconds = totals.movingSeconds + totals.restSeconds + totals.staySeconds;

  return {
    rows,
    days,
    totals: {
      movingSeconds: totals.movingSeconds,
      restSeconds: totals.restSeconds,
      staySeconds: totals.staySeconds,
      activeSeconds,
      elapsedSeconds: rows.at(-1)?.elapsedSeconds ?? 0,
    },
  };
};

/**
 * legIndex 구간(경유점 legIndex → legIndex + 1)의 fraction(0–1) 지점까지 출발부터 걸린 시간 (초).
 * 구간 시작은 그 경유점 출발, 끝은 다음 경유점 도착이다. 범위 밖 값은 잘라 쓰고, 빈 시간표면 null (가상 등산 HUD)
 */
export const interpolateTimetableElapsed = (
  timetable: Timetable,
  legIndex: number,
  fraction: number,
): number | null => {
  const legCount = timetable.rows.length - 1;

  if (legCount < 1) {
    return null;
  }

  const index = clamp(Math.floor(legIndex), 0, legCount - 1);
  const start = timetable.rows[index]?.departureElapsedSeconds ?? 0;
  const end = timetable.rows[index + 1]?.elapsedSeconds ?? start;

  return start + (end - start) * clamp(fraction, 0, 1);
};
