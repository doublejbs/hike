import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { EARTH_RADIUS_METERS } from '@shared/domain/geo/GeoMath';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export const normalizeBearing = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** a → b로 가는 가장 짧은 회전 각 (-180, 180] */
export const shortestAngleDelta = (from: number, to: number): number => {
  const delta = normalizeBearing(to - from);

  return delta > 180 ? delta - 360 : delta;
};

/** 시작점에서 방위·거리만큼 떨어진 지점 (구면) */
export const destinationPoint = (origin: GeoPoint, bearing: number, distance: number): GeoPoint => {
  const angular = distance / EARTH_RADIUS_METERS;
  const theta = bearing * DEG_TO_RAD;
  const lat1 = origin.lat * DEG_TO_RAD;
  const lng1 = origin.lng * DEG_TO_RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(theta));
  const lng2 =
    lng1 +
    Math.atan2(Math.sin(theta) * Math.sin(angular) * Math.cos(lat1), Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2));

  return { lat: lat2 * RAD_TO_DEG, lng: lng2 * RAD_TO_DEG };
};

export const boundsAround = (center: GeoPoint, latSpan: number, lngSpan: number): BoundingBox => ({
  south: center.lat - latSpan,
  west: center.lng - lngSpan,
  north: center.lat + latSpan,
  east: center.lng + lngSpan,
});

/** 좌표를 동일성 비교용 문자열 키로 만든다 */
export const toPointKey = (point: GeoPoint): string => `${point.lng.toFixed(7)},${point.lat.toFixed(7)}`;
