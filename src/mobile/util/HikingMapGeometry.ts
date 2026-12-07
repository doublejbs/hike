import type { FeatureCollection, Polygon } from 'geojson';
import { DEG_TO_RAD, EARTH_RADIUS_METERS } from '@shared/domain/geo/GeoMath';
import type { GeoPoint } from '@shared/model/GeoPoint';

/** 정확도 원을 이루는 꼭짓점 수 (닫는 점 제외) */
export const ACCURACY_CIRCLE_STEPS = 48;

const RAD_TO_DEG = 1 / DEG_TO_RAD;
const FULL_TURN_RADIANS = Math.PI * 2;

const EMPTY_COLLECTION: FeatureCollection<Polygon> = { type: 'FeatureCollection', features: [] };

/**
 * 내 위치 정확도 원 (반지름 m). 수백 m 이하 원이므로 위도에 따른 경도 축척만 반영한 근사로 충분하다.
 * 좌표·반지름이 올바르지 않으면 빈 컬렉션.
 */
export const buildAccuracyCircle = (
  center: GeoPoint,
  radiusMeters: number,
  steps = ACCURACY_CIRCLE_STEPS,
): FeatureCollection<Polygon> => {
  if (
    !Number.isFinite(center.lat) ||
    !Number.isFinite(center.lng) ||
    !Number.isFinite(radiusMeters) ||
    radiusMeters <= 0
  ) {
    return EMPTY_COLLECTION;
  }

  const latRadius = (radiusMeters / EARTH_RADIUS_METERS) * RAD_TO_DEG;
  const lngRadius = latRadius / Math.max(Math.cos(center.lat * DEG_TO_RAD), 1e-6);
  const ring: [number, number][] = [];

  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * FULL_TURN_RADIANS;

    ring.push([center.lng + lngRadius * Math.sin(angle), center.lat + latRadius * Math.cos(angle)]);
  }

  const first = ring[0];

  if (first) {
    ring.push([first[0], first[1]]);
  }

  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} }],
  };
};

export const createEmptyAccuracyCircle = (): FeatureCollection<Polygon> => EMPTY_COLLECTION;
