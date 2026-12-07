import { getTimes } from 'suncalc';
import type { GeoPoint } from '../../model/GeoPoint';
import { SunsetRiskLevel } from '../../model/SunsetRiskLevel';
import { isValidTimeMs } from '../../util/TimeUtil';
import { getLocalSolarNoon } from '../sun/DaylightPlanner';

/** 도착 예상이 일몰 이 시간 전 이후면 경고한다 (ms) */
export const SUNSET_WARNING_MARGIN_MS = 30 * 60_000;

interface SunsetRiskInput {
  /** 현재 위치 */
  point: GeoPoint;
  /** 현재 시각 (ms) */
  nowMs: number;
  /** 도착 예상 시각 (ms) */
  arrivalMs: number;
}

/** 일몰 판정 결과 */
export interface SunsetRisk {
  level: SunsetRiskLevel;
  /** 비교한 일몰 시각 (ms). 일몰이 없는 날(극야·백야)이나 계산할 수 없으면 null */
  sunsetMs: number | null;
}

const NO_RISK: SunsetRisk = { level: SunsetRiskLevel.SAFE, sunsetMs: null };

const isValidPoint = (point: GeoPoint): boolean => Number.isFinite(point.lng) && Number.isFinite(point.lat);

/** nowMs가 속한 지방 태양일의 일몰 시각 (ms). 일몰이 없으면 null */
const computeSunsetMs = (point: GeoPoint, nowMs: number): number | null => {
  const solarNoon = getLocalSolarNoon(new Date(nowMs), point.lng, 0);
  const sunsetMs = getTimes(solarNoon, point.lat, point.lng).sunset?.getTime() ?? Number.NaN;

  return Number.isFinite(sunsetMs) ? sunsetMs : null;
};

const classifyArrival = (arrivalMs: number, sunsetMs: number): SunsetRiskLevel => {
  if (arrivalMs > sunsetMs) {
    return SunsetRiskLevel.DANGER;
  }

  if (arrivalMs >= sunsetMs - SUNSET_WARNING_MARGIN_MS) {
    return SunsetRiskLevel.WARNING;
  }

  return SunsetRiskLevel.SAFE;
};

/**
 * 현재 위치·날짜(지방 태양일)의 일몰과 도착 예상 시각을 비교한다.
 * 이미 일몰이 지났으면 AFTER_SUNSET, 일몰 후 도착이면 DANGER, 일몰 30분 전 ~ 일몰 도착이면 WARNING, 그 밖은 SAFE.
 * 일몰이 없는 날이나 현재 시각·좌표가 올바르지 않으면 { SAFE, null }
 */
export const evaluateSunsetRisk = ({ point, nowMs, arrivalMs }: SunsetRiskInput): SunsetRisk => {
  if (!isValidTimeMs(nowMs) || !isValidPoint(point)) {
    return { ...NO_RISK };
  }

  const sunsetMs = computeSunsetMs(point, nowMs);

  if (sunsetMs === null) {
    return { ...NO_RISK };
  }

  if (nowMs >= sunsetMs) {
    return { level: SunsetRiskLevel.AFTER_SUNSET, sunsetMs };
  }

  if (Number.isNaN(arrivalMs)) {
    return { level: SunsetRiskLevel.SAFE, sunsetMs };
  }

  return { level: classifyArrival(arrivalMs, sunsetMs), sunsetMs };
};
