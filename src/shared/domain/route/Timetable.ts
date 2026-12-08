import type { Timetable, TimetableRow } from '../../model/Timetable';
import type { TimetableSettings } from '../../model/TimetableSettings';
import { clamp } from '../../util/MathUtil';
import { isValidTimeMs } from '../../util/TimeUtil';
import { PACE_MULTIPLIERS, PACK_MULTIPLIERS, normalizeTimetableSettings } from './TimetableSettingsRules';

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
  totals: { movingSeconds: 0, restSeconds: 0, staySeconds: 0, totalSeconds: 0 },
};

const isValidLeg = (leg: TimetableLeg): boolean =>
  Number.isFinite(leg.durationSeconds) &&
  leg.durationSeconds >= 0 &&
  Number.isFinite(leg.distance) &&
  leg.distance >= 0;

/** 출발 시각 + 경과(초)를 분 단위로 반올림한 ISO 시각 */
const toRoundedIso = (departureMs: number, elapsedSeconds: number): string =>
  new Date(Math.round((departureMs + elapsedSeconds * 1000) / MINUTE_MS) * MINUTE_MS).toISOString();

/**
 * 구간별 Tobler 시간에 페이스·짐 배율을 곱하고, 이동 시간에 비례한 휴식과 중간 경유점의 머무는 시간을 더해
 * 경유점별 도착·출발 시각을 계산한다 (F27-B).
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
  const stayMinutesAt = (index: number): number => (index === lastIndex ? 0 : (normalized.stayMinutes[index] ?? 0));
  const movingOf = (leg: TimetableLeg): number => leg.durationSeconds * multiplier;
  // 이동 시간에 비례한 연속 값 — 구간 경계에서 끊기지 않는다
  const restOf = (moving: number): number =>
    (moving / SECONDS_PER_HOUR) * normalized.restMinutesPerHour * SECONDS_PER_MINUTE;
  const totalElapsed = legs.reduce((sum, leg, legIndex) => {
    const moving = movingOf(leg);

    return sum + moving + restOf(moving) + stayMinutesAt(legIndex + 1) * SECONDS_PER_MINUTE;
  }, 0);

  // 시각 문자열을 만들기 전에 마지막 도착이 Date 범위 안인지 본다 (경과는 늘기만 하므로 끝만 보면 된다)
  if (!isValidTimeMs(departureMs + totalElapsed * 1000)) {
    return EMPTY_TIMETABLE;
  }

  const rows: TimetableRow[] = [
    {
      index: 0,
      arrival: null,
      stayMinutes: 0,
      departure: toRoundedIso(departureMs, 0),
      cumulativeDistance: 0,
      elapsedSeconds: 0,
      departureElapsedSeconds: 0,
    },
  ];
  let movingSeconds = 0;
  let restSeconds = 0;
  let staySeconds = 0;
  let elapsed = 0;
  let distance = 0;

  legs.forEach((leg, legIndex) => {
    const index = legIndex + 1;
    const moving = movingOf(leg);
    const rest = restOf(moving);
    const isLast = index === lastIndex;
    const stayMinutes = stayMinutesAt(index);
    const arrivalElapsed = elapsed + moving + rest;

    movingSeconds += moving;
    restSeconds += rest;
    staySeconds += stayMinutes * SECONDS_PER_MINUTE;
    distance += leg.distance;
    elapsed = arrivalElapsed + stayMinutes * SECONDS_PER_MINUTE;

    rows.push({
      index,
      arrival: toRoundedIso(departureMs, arrivalElapsed),
      stayMinutes,
      departure: isLast ? null : toRoundedIso(departureMs, elapsed),
      cumulativeDistance: distance,
      elapsedSeconds: arrivalElapsed,
      departureElapsedSeconds: isLast ? null : elapsed,
    });
  });

  return {
    rows,
    totals: {
      movingSeconds,
      restSeconds,
      staySeconds,
      totalSeconds: movingSeconds + restSeconds + staySeconds,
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
