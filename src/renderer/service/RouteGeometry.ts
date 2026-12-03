import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { SacScale } from '@shared/model/SacScale';
import type { Trail } from '@shared/model/Trail';
import { computeDistance } from '@shared/domain/geo/GeoMath';
import { findMaxSacScale } from '@shared/domain/route/DifficultyRater';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { toPointKey } from '@renderer/util/GeoExtra';

/** 구간들을 이어 붙인다. 이음점 중복은 제거한다 */
export const concatLegs = (legs: GeoPoint[][]): GeoPoint[] => {
  const result: GeoPoint[] = [];

  legs.forEach((leg) => {
    leg.forEach((point, index) => {
      const last = result.at(-1);

      if (index === 0 && last && last.lng === point.lng && last.lat === point.lat) {
        return;
      }

      result.push(point);
    });
  });

  return result;
};

const findNearestIndex = (path: GeoPoint[], point: GeoPoint, fromIndex: number): number => {
  let bestIndex = fromIndex;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = fromIndex; i < path.length; i += 1) {
    const distance = computeDistance(path[i]!, point);

    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }

  return bestIndex;
};

/** 고정 경로(저장·GPX)를 경유점 위치에서 잘라 구간으로 만든다. 경유점이 부족하면 시작·끝을 쓴다 */
export const splitPathAtWaypoints = (
  path: GeoPoint[],
  waypoints: GeoPoint[],
): { waypoints: SnappedWaypoint[]; legs: GeoPoint[][] } => {
  const first = path[0];
  const last = path.at(-1);

  if (!first || !last) {
    return { waypoints: [], legs: [] };
  }

  const anchors = waypoints.length >= 2 ? waypoints : [first, last];
  const indices: number[] = [];

  anchors.forEach((anchor, order) => {
    const fromIndex = indices.at(-1) ?? 0;
    const index = order === 0 ? findNearestIndex(path, anchor, 0) : findNearestIndex(path, anchor, fromIndex);

    indices.push(order === anchors.length - 1 && index <= fromIndex ? path.length - 1 : index);
  });

  // 시작·끝은 경로 양 끝에 고정한다
  indices[0] = 0;
  indices[indices.length - 1] = path.length - 1;

  const legs: GeoPoint[][] = [];

  for (let i = 1; i < indices.length; i += 1) {
    legs.push(path.slice(indices[i - 1], (indices[i] ?? 0) + 1));
  }

  return {
    waypoints: indices.map((index) => ({ nodeId: null, point: { lng: path[index]!.lng, lat: path[index]!.lat } })),
    legs,
  };
};

/** 원본 고도 경로를 따라 distances(누적 거리) 위치의 고도를 선형 보간한다 */
export const interpolateSourceElevations = (source: ElevatedPoint[], distances: number[]): number[] => {
  const cumulative: number[] = [];
  let total = 0;

  source.forEach((point, index) => {
    const previous = source[index - 1];

    if (previous) {
      total += computeDistance(previous, point);
    }

    cumulative.push(total);
  });

  let cursor = 0;

  return distances.map((distance) => {
    while (cursor < cumulative.length - 2 && (cumulative[cursor + 1] ?? 0) < distance) {
      cursor += 1;
    }

    const start = source[cursor];
    const end = source[cursor + 1] ?? start;

    if (!start || !end) {
      return 0;
    }

    const startDistance = cumulative[cursor] ?? 0;
    const span = (cumulative[cursor + 1] ?? startDistance) - startDistance;
    const t = span > 0 ? Math.min(1, Math.max(0, (distance - startDistance) / span)) : 0;

    return start.elevation + (end.elevation - start.elevation) * t;
  });
};

const sacLookupCache = new WeakMap<Trail[], Map<string, SacScale>>();

/** 등산로 꼭짓점 좌표 → sac_scale. 경로 좌표는 그래프 노드(=등산로 꼭짓점)이므로 정확히 일치한다 */
const getSacLookup = (trails: Trail[]): Map<string, SacScale> => {
  const cached = sacLookupCache.get(trails);

  if (cached) {
    return cached;
  }

  const lookup = new Map<string, SacScale>();

  trails.forEach((trail) => {
    const scale = trail.sacScale;

    if (!scale) {
      return;
    }

    trail.points.forEach((point) => {
      const key = toPointKey(point);
      const current = lookup.get(key);

      lookup.set(key, findMaxSacScale([current, scale]) ?? scale);
    });
  });

  sacLookupCache.set(trails, lookup);

  return lookup;
};

export const findRouteMaxSacScale = (points: GeoPoint[], trails: Trail[]): SacScale | undefined => {
  const lookup = getSacLookup(trails);

  return findMaxSacScale(points.map((point) => lookup.get(toPointKey(point))));
};
