import { DEG_TO_RAD, EARTH_RADIUS_METERS, computeDistance } from '@shared/domain/geo/GeoMath';
import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';

/** 상위 산으로 인정하는 정상까지 최대 거리 (m) */
export const PARENT_MOUNTAIN_MAX_METERS = 5000;

/** 위도 1도의 거리 (m) — 하버사인 거리와 같은 지구 반지름 기준이라 사전 거르기가 실제 거리보다 좁아지지 않는다 */
const METERS_PER_LAT_DEGREE = EARTH_RADIUS_METERS * DEG_TO_RAD;
/** 산림청 등산로 id: `kfs/<산 코드>/<일련번호>/<조각>` */
const KFS_TRAIL_ID_PATTERN = /^kfs\/([^/]+)\/[^/]+\/[^/]+$/;
const KFS_MOUNTAIN_ID_PREFIX = 'kfs-';

/** 상위 산을 찾을 대상 — 등산로면 id와 좌표 목록, POI면 한 점 */
export interface ParentMountainTarget {
  id?: string;
  points: GeoPoint[];
}

/** 대상 좌표의 경계 상자를 maxMeters만큼 넓힌 위·경도 상자 */
const computeSearchBounds = (points: GeoPoint[], maxMeters: number): BoundingBox => {
  const box = points.reduce<BoundingBox>(
    (acc, point) => ({
      south: Math.min(acc.south, point.lat),
      west: Math.min(acc.west, point.lng),
      north: Math.max(acc.north, point.lat),
      east: Math.max(acc.east, point.lng),
    }),
    {
      south: Number.POSITIVE_INFINITY,
      west: Number.POSITIVE_INFINITY,
      north: Number.NEGATIVE_INFINITY,
      east: Number.NEGATIVE_INFINITY,
    },
  );
  const { south, north } = box;
  const latMargin = maxMeters / METERS_PER_LAT_DEGREE;
  // 경도 1도 거리는 고위도 쪽에서 가장 짧으므로 그쪽 기준으로 넉넉히 넓힌다
  const maxAbsLat = Math.min(89, Math.max(Math.abs(south), Math.abs(north)) + latMargin);
  const lngMargin = maxMeters / (METERS_PER_LAT_DEGREE * Math.cos(maxAbsLat * DEG_TO_RAD));

  return {
    south: south - latMargin,
    west: box.west - lngMargin,
    north: north + latMargin,
    east: box.east + lngMargin,
  };
};

const isInBounds = (point: GeoPoint, bounds: BoundingBox): boolean =>
  point.lat >= bounds.south &&
  point.lat <= bounds.north &&
  point.lng >= bounds.west &&
  point.lng <= bounds.east;

/** 대상 좌표 중 가장 가까운 점과 정상 사이 거리 (m) */
const computeDistanceToTarget = (summit: GeoPoint, points: GeoPoint[]): number =>
  points.reduce((min, point) => Math.min(min, computeDistance(summit, point)), Number.POSITIVE_INFINITY);

/** 산림청 등산로 id의 산 코드에 해당하는 산 */
const findKfsMountain = (id: string | undefined, mountains: Mountain[]): Mountain | null => {
  const code = id ? KFS_TRAIL_ID_PATTERN.exec(id)?.[1] : undefined;

  if (!code) {
    return null;
  }

  const mountainId = `${KFS_MOUNTAIN_ID_PREFIX}${code}`;

  return mountains.find((mountain) => mountain.id === mountainId) ?? null;
};

/**
 * 등산로·POI의 상위 산 (F25).
 * 1순위 산림청 등산로 id의 산, 2순위 정상이 5 km 이내인 고른 산(산 목록에 있을 때만 — 임시 산 제외), 3순위 정상이 5 km 이내에서 가장 가까운 산(같으면 목록 순서). 없으면 null.
 * maxMeters로 2·3순위 거리 한도를 바꾼다 (경로 작성 산 자동 선택의 화면 중심 기준 10 km — F26)
 */
export const findParentMountain = (
  target: ParentMountainTarget,
  mountains: Mountain[],
  selectedMountain: Mountain | null,
  maxMeters = PARENT_MOUNTAIN_MAX_METERS,
): Mountain | null => {
  const kfsMountain = findKfsMountain(target.id, mountains);

  if (kfsMountain) {
    return kfsMountain;
  }

  if (target.points.length === 0) {
    return null;
  }

  const isSelectedListed =
    selectedMountain !== null && mountains.some((mountain) => mountain.id === selectedMountain.id);

  if (
    selectedMountain &&
    isSelectedListed &&
    computeDistanceToTarget(selectedMountain.summit, target.points) <= maxMeters
  ) {
    return selectedMountain;
  }

  const bounds = computeSearchBounds(target.points, maxMeters);
  let nearest: Mountain | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const mountain of mountains) {
    if (!isInBounds(mountain.summit, bounds)) {
      continue;
    }

    const distance = computeDistanceToTarget(mountain.summit, target.points);

    // 같은 거리면 먼저 나온 산을 유지한다 (큐레이션 먼저)
    if (distance <= maxMeters && distance < nearestDistance) {
      nearest = mountain;
      nearestDistance = distance;
    }
  }

  return nearest;
};
