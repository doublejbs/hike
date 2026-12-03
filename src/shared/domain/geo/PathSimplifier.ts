import type { GeoPoint } from '../../model/GeoPoint';
import { EARTH_RADIUS_METERS } from './GeoMath';

interface PlanePoint {
  x: number;
  y: number;
}

const DEG_TO_RAD = Math.PI / 180;
/** 점 수 상한을 맞출 때 허용 오차를 늘리는 배율 */
const TOLERANCE_GROWTH = 2;
/** 허용 오차를 늘리는 최대 횟수 (2^40배면 어떤 경로든 양 끝만 남는다) */
const MAX_TOLERANCE_STEPS = 40;
/** 허용 오차 0에서 키우기 시작할 때의 최소값 (m) */
const MIN_GROWTH_TOLERANCE_METERS = 0.1;
/** 두 끝 점만 남는 최소 점 수 */
const MIN_PATH_POINTS = 2;

/** 경로 평균 위도 기준 등장방형 투영 (m) */
const projectPath = (path: GeoPoint[]): PlanePoint[] => {
  const origin = path[0]!;
  const meanLat = path.reduce((sum, point) => sum + point.lat, 0) / path.length;
  const metersPerDegreeLat = EARTH_RADIUS_METERS * DEG_TO_RAD;
  const metersPerDegreeLng = metersPerDegreeLat * Math.cos(meanLat * DEG_TO_RAD);

  return path.map((point) => ({
    x: (point.lng - origin.lng) * metersPerDegreeLng,
    y: (point.lat - origin.lat) * metersPerDegreeLat,
  }));
};

const measureSquaredDistanceToSegment = (point: PlanePoint, a: PlanePoint, b: PlanePoint): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  const footX = a.x + dx * t - point.x;
  const footY = a.y + dy * t - point.y;

  return footX * footX + footY * footY;
};

/**
 * Douglas–Peucker 단순화. 남는 점은 원래 꼭짓점이며 양 끝은 항상 남는다.
 * 원 경로의 모든 점은 결과 경로에서 toleranceMeters 이내에 있다 (경로 평균 위도 기준 평면 근사).
 */
export const simplifyPath = (path: GeoPoint[], toleranceMeters: number): GeoPoint[] => {
  if (path.length < MIN_PATH_POINTS + 1) {
    return path.slice();
  }

  const plane = projectPath(path);
  const toleranceSquared = Math.max(0, toleranceMeters) ** 2;
  const keep = new Uint8Array(path.length);
  const stack: Array<[number, number]> = [[0, path.length - 1]];

  keep[0] = 1;
  keep[path.length - 1] = 1;

  for (let span = stack.pop(); span; span = stack.pop()) {
    const [first, last] = span;
    const a = plane[first]!;
    const b = plane[last]!;
    let farthestIndex = -1;
    let farthestSquared = toleranceSquared;

    for (let i = first + 1; i < last; i += 1) {
      const squared = measureSquaredDistanceToSegment(plane[i]!, a, b);

      if (squared > farthestSquared) {
        farthestSquared = squared;
        farthestIndex = i;
      }
    }

    if (farthestIndex >= 0) {
      keep[farthestIndex] = 1;
      stack.push([first, farthestIndex], [farthestIndex, last]);
    }
  }

  return path.filter((_, index) => keep[index] === 1);
};

/** toleranceMeters로 단순화하고, 점이 maxPoints보다 많으면 허용 오차를 두 배씩 키워 다시 줄인다 */
export const simplifyPathToLimit = (path: GeoPoint[], toleranceMeters: number, maxPoints: number): GeoPoint[] => {
  const limit = Math.max(MIN_PATH_POINTS, Math.floor(maxPoints));
  let tolerance = Math.max(0, toleranceMeters);
  let result = simplifyPath(path, tolerance);

  // 결과를 다시 단순화하면 오차가 누적되므로 매번 원 경로에서 다시 줄인다
  for (let step = 0; step < MAX_TOLERANCE_STEPS && result.length > limit; step += 1) {
    tolerance = Math.max(tolerance * TOLERANCE_GROWTH, MIN_GROWTH_TOLERANCE_METERS);
    result = simplifyPath(path, tolerance);
  }

  return result;
};
