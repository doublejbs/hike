import { getPosition } from 'suncalc';
import type { GeoPoint } from '../../model/GeoPoint';
import type { SunPosition } from '../../model/SceneLighting';

const FULL_TURN_DEGREES = 360;

/** 방위를 0 이상 360 미만으로 맞춘다 */
const normalizeAzimuth = (azimuth: number): number => {
  const normalized = ((azimuth % FULL_TURN_DEGREES) + FULL_TURN_DEGREES) % FULL_TURN_DEGREES;

  // 부동소수 반올림으로 정확히 360이 되는 경우를 막는다
  return normalized >= FULL_TURN_DEGREES ? 0 : normalized;
};

/**
 * 지점·시각의 태양 고도·방위 (도).
 * suncalc v2의 getPosition은 이미 도 단위·북 0° 시계 방향 방위를 돌려주므로 범위만 정규화한다.
 */
export const computeSunPosition = (point: GeoPoint, date: Date): SunPosition => {
  const { altitude, azimuth } = getPosition(date, point.lat, point.lng);

  return { altitude, azimuth: normalizeAzimuth(azimuth) };
};
