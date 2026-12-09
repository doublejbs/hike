import type { DaylightPlan } from '../../model/DaylightPlan';
import type { GeoPoint } from '../../model/GeoPoint';
import type { TimetableDay } from '../../model/Timetable';
import { isValidTimeMs } from '../../util/TimeUtil';
import { planDaylightSafely } from '../sun/DaylightPlanner';

/** 일몰 전에 남겨 둘 여유 (분) */
export const SUNSET_BUFFER_MINUTES = 30;

const MINUTE_MS = 60_000;

export interface LatestDepartureInput {
  /**
   * 같은 출발 시각·전체 소요로 이미 계산한 일조 결과 (DaylightPlanner — 비교 기준 태양일의 일출·일몰을 쓴다).
   * 계산할 수 없었으면 null
   */
  daylight: DaylightPlan | null;
  /** 시간표의 전체 소요 시간 (초) */
  totalSeconds: number;
}

/** 일몰 역산 결과 (F27-C) */
export interface LatestDeparture {
  /** 분 내림한 "늦어도 출발" 시각이 그날 일출 이후인지 (해가 떠 있는 동안 끝낼 수 있는지) */
  canFinishInDaylight: boolean;
  /** 늦어도 출발해야 하는 시각 ISO 8601 (분 단위 내림). 하루 안에 마칠 수 없으면 null */
  latestDeparture: string | null;
  /** 비교에 쓴 일출·일몰 ISO 8601 (DaylightPlanner의 비교 기준 태양일) */
  sunrise: string;
  sunset: string;
}

/**
 * 일조 결과의 일몰에서 여유 30분과 전체 소요 시간을 빼 "늦어도 출발" 시각을 구한다 (분 단위 내림).
 * 내린 시각이 그날 일출보다 이르면 하루 안에 마칠 수 없다.
 * 입력이 올바르지 않거나 역산 시각이 Date 범위를 벗어나면 null
 */
export const computeLatestDeparture = ({ daylight, totalSeconds }: LatestDepartureInput): LatestDeparture | null => {
  if (!daylight || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return null;
  }

  const sunriseMs = Date.parse(daylight.sunrise);
  const sunsetMs = Date.parse(daylight.sunset);
  // "늦어도" 시각이므로 분 단위로 내린다 (반올림하면 최대 30초 늦게 안내할 수 있다)
  const latestMs =
    Math.floor((sunsetMs - SUNSET_BUFFER_MINUTES * MINUTE_MS - totalSeconds * 1000) / MINUTE_MS) * MINUTE_MS;

  if (!isValidTimeMs(sunriseMs) || !isValidTimeMs(sunsetMs) || !isValidTimeMs(latestMs)) {
    return null;
  }

  // 안내하는 값(내린 시각)으로 판정한다 — 내리기 전 값으로 보면 일출 전 시각을 "가능"으로 안내할 수 있다
  const canFinishInDaylight = latestMs >= sunriseMs;

  return {
    canFinishInDaylight,
    latestDeparture: canFinishInDaylight ? new Date(latestMs).toISOString() : null,
    sunrise: daylight.sunrise,
    sunset: daylight.sunset,
  };
};

/** 일차 하나의 일몰 확인 결과 (F30) */
export interface DaySunsetCheck {
  day: number;
  /** 비교에 쓴 일몰 ISO 8601 (그 날 출발 시각의 비교 기준 태양일 — DaylightPlanner) */
  sunset: string;
  /** 그 날 마지막 경유점 도착이 일몰보다 늦은지 */
  arrivesAfterSunset: boolean;
  /** 일몰까지 남는 여유 (분, 반올림). 음수면 일몰 이후 도착 */
  marginMinutes: number;
}

/**
 * 일차마다 그 날 도착 시각이 그 날 일몰보다 늦은지와 일몰까지 여유(분)를 계산한다 (F30).
 * 일몰은 기존 일조 계산(DaylightPlanner)을 그 날 출발 시각·그 날 소요 시간으로 다시 써서 구한다.
 * 일몰을 구할 수 없는 날(출발 시각이 잘못됐거나 Date 범위 밖)은 null
 */
export const computeDaySunsetChecks = (
  days: readonly TimetableDay[],
  summit: GeoPoint,
): (DaySunsetCheck | null)[] =>
  days.map((day) => {
    const departureMs = Date.parse(day.departure);

    if (!isValidTimeMs(departureMs)) {
      return null;
    }

    const plan = planDaylightSafely({
      summit,
      departure: new Date(departureMs),
      durationSeconds: day.totalSeconds,
    });

    if (!plan) {
      return null;
    }

    return {
      day: day.day,
      sunset: plan.sunset,
      arrivesAfterSunset: plan.arrivesAfterSunset,
      marginMinutes: plan.marginMinutes,
    };
  });
