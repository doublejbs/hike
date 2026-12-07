import { getPosition, getTimes } from 'suncalc';
import type { DaylightPlan } from '../../model/DaylightPlan';
import type { GeoPoint } from '../../model/GeoPoint';
import { isValidTimeMs } from '../../util/TimeUtil';

export interface DaylightInput {
  /** 정상(또는 산행지 대표) 좌표 */
  summit: GeoPoint;
  departure: Date;
  /** 예상 산행 시간 (초) */
  durationSeconds: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60_000;

/** 경도 1시간당 각도 (°) */
const DEGREES_PER_HOUR = 15;
const NOON_HOUR = 12;
/** 일출·일몰 기준 고도 (°). suncalc의 sunrise/sunset 기준과 같다 */
const SUNRISE_ALTITUDE_DEGREES = -0.833;
/** 어둠 계산에서 출발·도착 태양일 앞뒤로 더 살펴볼 날 수 */
const DAY_SCAN_PADDING = 1;
/**
 * 어둠 계산에서 출발 이후 살펴볼 최대 태양일 수. 이보다 긴 산행은 출발 후 이 날짜 안에서만 낮 구간을 본다.
 * 계산 시간이 무한히 늘어나는 것을 막기 위한 상한이다.
 */
const MAX_SCAN_DAYS = 30;
const INVALID_INPUT_MESSAGE = '일조 계산에 사용할 출발 시각 또는 소요 시간이 올바르지 않습니다.';

interface SolarDay {
  sunriseMs: number;
  sunsetMs: number;
  duskMs: number;
}

/**
 * 출발 시각이 속한 지방 태양일에서 dayOffset일 뒤의 지방 태양 정오(UTC 시각)를 구한다.
 * suncalc 버전에 따라 getTimes가 넘긴 시각의 UTC 날짜나 가까운 남중을 기준으로 계산하므로,
 * 산행일의 정오를 넘겨 동아시아 경도에서도 같은 날의 일출·일몰을 얻도록 고정한다.
 */
export const getLocalSolarNoon = (departure: Date, lng: number, dayOffset: number): Date => {
  const offsetMs = (lng / DEGREES_PER_HOUR) * HOUR_MS;
  const localMs = departure.getTime() + offsetMs;
  const localMidnightMs = (Math.floor(localMs / DAY_MS) + dayOffset) * DAY_MS;

  return new Date(localMidnightMs + NOON_HOUR * HOUR_MS - offsetMs);
};

const toValidTime = (date: Date | null | undefined, fallbackMs: number): number => {
  const time = date?.getTime() ?? Number.NaN;

  return Number.isFinite(time) ? time : fallbackMs;
};

interface TimeInterval {
  startMs: number;
  endMs: number;
}

const isValidDate = (date: Date | null | undefined): date is Date =>
  date !== null && date !== undefined && Number.isFinite(date.getTime());

/**
 * 한 지방 태양일의 낮(일출→일몰) 구간. 일출·일몰이 모두 없으면(극야·백야) 정오의 태양 고도로
 * 판단해 백야면 태양일 전체, 극야면 null이다. 둘 중 하나만 없으면 그쪽을 태양일 경계로 채운다.
 */
const computeDaylightInterval = (summit: GeoPoint, departure: Date, dayOffset: number): TimeInterval | null => {
  const solarNoon = getLocalSolarNoon(departure, summit.lng, dayOffset);
  const times = getTimes(solarNoon, summit.lat, summit.lng);
  const noonMs = toValidTime(times.solarNoon, solarNoon.getTime());
  const dayStartMs = noonMs - NOON_HOUR * HOUR_MS;
  const dayEndMs = noonMs + NOON_HOUR * HOUR_MS;
  const hasSunrise = isValidDate(times.sunrise);
  const hasSunset = isValidDate(times.sunset);

  if (!hasSunrise && !hasSunset) {
    const { altitude } = getPosition(new Date(noonMs), summit.lat, summit.lng);

    if (altitude > SUNRISE_ALTITUDE_DEGREES) {
      return { startMs: dayStartMs, endMs: dayEndMs };
    }

    return null;
  }

  return {
    startMs: toValidTime(times.sunrise, dayStartMs),
    endMs: toValidTime(times.sunset, dayEndMs),
  };
};

/** 시작 순으로 정렬해 겹치거나 맞닿은 구간을 합친다 */
const mergeIntervals = (intervals: TimeInterval[]): TimeInterval[] => {
  const sorted = [...intervals].sort((left, right) => left.startMs - right.startMs);
  const merged: TimeInterval[] = [];

  for (const interval of sorted) {
    const last = merged[merged.length - 1];

    if (last && interval.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, interval.endMs);
    } else {
      merged.push({ ...interval });
    }
  }

  return merged;
};

/** 출발 태양일 기준으로 도착 시각이 며칠 뒤 태양일에 속하는지 */
const countSolarDaysBetween = (departureMs: number, arrivalMs: number, lng: number): number => {
  const offsetMs = (lng / DEGREES_PER_HOUR) * HOUR_MS;

  return Math.floor((arrivalMs + offsetMs) / DAY_MS) - Math.floor((departureMs + offsetMs) / DAY_MS);
};

/**
 * [departure, arrival] 중 낮 구간과 겹치는 시간 (ms).
 * 산행이 여러 날에 걸칠 수 있으므로 출발 전날부터 도착 다음 날까지의 모든 태양일 낮 구간을 본다.
 */
const computeDaylightOverlapMs = (summit: GeoPoint, departure: Date, arrivalMs: number): number => {
  const departureMs = departure.getTime();
  const lastOffset = Math.min(countSolarDaysBetween(departureMs, arrivalMs, summit.lng) + DAY_SCAN_PADDING, MAX_SCAN_DAYS);
  const intervals: TimeInterval[] = [];

  for (let dayOffset = -DAY_SCAN_PADDING; dayOffset <= lastOffset; dayOffset += 1) {
    const interval = computeDaylightInterval(summit, departure, dayOffset);

    if (interval) {
      intervals.push(interval);
    }
  }

  return mergeIntervals(intervals).reduce((total, { startMs, endMs }) => {
    const overlapMs = Math.min(endMs, arrivalMs) - Math.max(startMs, departureMs);

    return total + Math.max(0, overlapMs);
  }, 0);
};

const computeSolarDay = (summit: GeoPoint, departure: Date, dayOffset: number): SolarDay => {
  const solarNoon = getLocalSolarNoon(departure, summit.lng, dayOffset);
  const times = getTimes(solarNoon, summit.lat, summit.lng);
  const noonMs = toValidTime(times.solarNoon, solarNoon.getTime());
  // 백야·극야 등으로 값이 없으면 태양일의 시작·끝으로 대체한다
  const sunriseMs = toValidTime(times.sunrise, noonMs - NOON_HOUR * HOUR_MS);
  const sunsetMs = toValidTime(times.sunset, noonMs + NOON_HOUR * HOUR_MS);
  const duskMs = toValidTime(times.dusk, sunsetMs);

  return { sunriseMs, sunsetMs, duskMs };
};

/**
 * 비교 기준 태양일: 출발 시각이 속한 지방 태양일. 단, 그날 시민 박명 종료 이후 출발이면
 * 다음 날 낮을 겨냥한 야간·무박 출발로 보고 다음 태양일을 쓴다.
 * (KST처럼 표준시가 지방 태양시보다 앞서는 지역의 자정 직후 출발도 이 규칙으로 당일과 비교된다)
 */
const selectSolarDay = (summit: GeoPoint, departure: Date): SolarDay => {
  const sameDay = computeSolarDay(summit, departure, 0);

  if (departure.getTime() > sameDay.duskMs) {
    return computeSolarDay(summit, departure, 1);
  }

  return sameDay;
};

/** 출발 시각이 유효하고, 소요 시간이 유한하며, 예상 도착 시각이 Date로 표현되는 범위 안인지 */
const isPlannableInput = ({ departure, durationSeconds }: DaylightInput): boolean =>
  Number.isFinite(durationSeconds) &&
  isValidTimeMs(departure.getTime()) &&
  isValidTimeMs(departure.getTime() + durationSeconds * 1000);

/**
 * 산행 일정의 일출·일몰·도착 시각과 일몰 전 여유를 계산한다.
 * 출발 시각·소요 시간이 올바르지 않거나 예상 도착 시각이 날짜 범위를 벗어나면 오류를 던진다
 */
export const planDaylight = (input: DaylightInput): DaylightPlan => {
  if (!isPlannableInput(input)) {
    throw new Error(INVALID_INPUT_MESSAGE);
  }

  const { summit, departure, durationSeconds } = input;

  const { sunriseMs, sunsetMs, duskMs } = selectSolarDay(summit, departure);
  const departureMs = departure.getTime();
  const arrivalMs = departureMs + durationSeconds * 1000;
  const durationMs = Math.max(0, arrivalMs - departureMs);
  const daylightOverlapMs = computeDaylightOverlapMs(summit, departure, arrivalMs);
  const darkMs = Math.max(0, durationMs - daylightOverlapMs);
  // 분 단위로 반올림해 UI에 −0m이나 "0m 늦습니다"가 나오지 않게 한다
  const marginMinutes = Math.round((sunsetMs - arrivalMs) / MINUTE_MS) || 0;

  return {
    sunrise: new Date(sunriseMs).toISOString(),
    sunset: new Date(sunsetMs).toISOString(),
    dusk: new Date(duskMs).toISOString(),
    departure: new Date(departureMs).toISOString(),
    arrival: new Date(arrivalMs).toISOString(),
    marginMinutes,
    departsBeforeSunrise: departureMs < sunriseMs,
    arrivesAfterSunset: marginMinutes < 0,
    darkMinutes: Math.round(darkMs / MINUTE_MS),
    isNightHike: durationMs > 0 && daylightOverlapMs === 0,
  };
};

/** planDaylight와 같지만, 계산할 수 없는 입력(planDaylight가 오류를 던지는 경우)이면 null을 돌려준다 */
export const planDaylightSafely = (input: DaylightInput): DaylightPlan | null =>
  isPlannableInput(input) ? planDaylight(input) : null;
