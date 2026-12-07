import type { GeoPoint } from '../../model/GeoPoint';
import { clamp } from '../../util/MathUtil';

/** 지구 평균 반지름 (m) */
export const EARTH_RADIUS_METERS = 6371008.8;

/** 도 → 라디안 */
export const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

interface SegmentProjection {
  /** 선분 위 비율 (0 = a, 1 = b) */
  t: number;
  /** 수선의 발 (선분 밖이면 가까운 끝점) */
  foot: GeoPoint;
}

interface PathLocation {
  point: GeoPoint;
  /** 해당 구간의 진행 방위각 (0–360°) */
  bearing: number;
  /** 위치가 속한 구간의 시작 꼭짓점 인덱스 */
  segmentIndex: number;
}

/** 두 점 사이의 하버사인 거리 (m) */
export const computeDistance = (a: GeoPoint, b: GeoPoint): number => {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const deltaLat = lat2 - lat1;
  const deltaLng = (b.lng - a.lng) * DEG_TO_RAD;
  const h = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** a에서 b로 향하는 초기 방위각 (0–360°, 북 0°, 시계방향) */
export const computeBearing = (a: GeoPoint, b: GeoPoint): number => {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const deltaLng = (b.lng - a.lng) * DEG_TO_RAD;
  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);
  const bearing = Math.atan2(y, x) * RAD_TO_DEG;

  return (bearing + 360) % 360;
};

/** 경위도 선형 보간. t=0이면 a, t=1이면 b와 정확히 같다 */
export const interpolatePoint = (a: GeoPoint, b: GeoPoint, t: number): GeoPoint => ({
  lng: (1 - t) * a.lng + t * b.lng,
  lat: (1 - t) * a.lat + t * b.lat,
});

/**
 * 점을 선분 a–b에 투영한다. 점 주변의 국지 등장방형 투영에서 수선의 발을 구하고 t를 0–1로 제한한다.
 * 길이 0 선분이면 t = 0, 발 = a
 */
export const projectOntoSegment = (point: GeoPoint, a: GeoPoint, b: GeoPoint): SegmentProjection => {
  const lngScale = Math.cos(point.lat * DEG_TO_RAD);
  const ax = (a.lng - point.lng) * lngScale;
  const ay = a.lat - point.lat;
  const dx = (b.lng - a.lng) * lngScale;
  const dy = b.lat - a.lat;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return { t: 0, foot: a };
  }

  const t = clamp(-(ax * dx + ay * dy) / lengthSquared, 0, 1);

  return { t, foot: interpolatePoint(a, b, t) };
};

/** 점과 선분 a–b 사이의 최단 거리 (m). 수선의 발까지 하버사인으로 잰다 */
export const computeDistanceToSegment = (point: GeoPoint, a: GeoPoint, b: GeoPoint): number =>
  computeDistance(point, projectOntoSegment(point, a, b).foot);

/** 점과 경로(선분 연결) 사이의 최단 거리 (m). 꼭짓점이 하나면 그 점까지, 없으면 Infinity */
export const computeDistanceToPath = (point: GeoPoint, path: GeoPoint[]): number => {
  const first = path[0];

  if (!first) {
    return Number.POSITIVE_INFINITY;
  }

  let min = computeDistance(point, first);

  for (let i = 1; i < path.length; i += 1) {
    min = Math.min(min, computeDistanceToSegment(point, path[i - 1]!, path[i]!));
  }

  return min;
};

/** 경로 전체 길이 (m) */
export const computePathLength = (points: GeoPoint[]): number => {
  let length = 0;

  for (let i = 1; i < points.length; i += 1) {
    length += computeDistance(points[i - 1]!, points[i]!);
  }

  return length;
};

/** 원래 꼭짓점을 모두 유지하면서 간격이 stepMeters를 넘지 않도록 점을 끼워 넣는다 */
export const resamplePath = (points: GeoPoint[], stepMeters: number): GeoPoint[] => {
  const first = points[0];

  if (!first) {
    return [];
  }

  const result: GeoPoint[] = [{ ...first }];

  for (let i = 1; i < points.length; i += 1) {
    const start = points[i - 1]!;
    const end = points[i]!;
    const length = computeDistance(start, end);
    const count = stepMeters > 0 ? Math.max(1, Math.ceil(length / stepMeters)) : 1;

    for (let k = 1; k < count; k += 1) {
      result.push(interpolatePoint(start, end, k / count));
    }

    result.push({ ...end });
  }

  return result;
};

/** 경로 시작점에서 distance(m)만큼 떨어진 위치를 찾는다. 범위를 벗어나면 양 끝으로 클램프한다 */
export const locateAlongPath = (points: GeoPoint[], distance: number): PathLocation => {
  const first = points[0];

  if (!first) {
    return { point: { lng: 0, lat: 0 }, bearing: 0, segmentIndex: 0 };
  }

  if (points.length === 1) {
    return { point: { ...first }, bearing: 0, segmentIndex: 0 };
  }

  if (distance <= 0) {
    return { point: { ...first }, bearing: computeBearing(first, points[1]!), segmentIndex: 0 };
  }

  let travelled = 0;

  for (let i = 1; i < points.length; i += 1) {
    const start = points[i - 1]!;
    const end = points[i]!;
    const length = computeDistance(start, end);

    if (length > 0 && travelled + length >= distance) {
      const t = (distance - travelled) / length;

      return { point: interpolatePoint(start, end, t), bearing: computeBearing(start, end), segmentIndex: i - 1 };
    }

    travelled += length;
  }

  const lastIndex = points.length - 1;
  const last = points[lastIndex]!;

  return { point: { ...last }, bearing: computeBearing(points[lastIndex - 1]!, last), segmentIndex: lastIndex - 1 };
};
