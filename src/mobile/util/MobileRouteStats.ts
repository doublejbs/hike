import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { RouteStats } from '@shared/model/RouteStats';
import { buildProfile } from '@shared/domain/route/ProfileBuilder';
import { computeRouteStats } from '@shared/domain/route/RouteStats';

const MIN_PATH_POINTS = 2;

const isValidPoint = (point: ElevatedPoint): boolean =>
  Number.isFinite(point.lat) && Number.isFinite(point.lng) && Number.isFinite(point.elevation);

/**
 * 계획 경로의 통계 (데스크탑 인스펙터와 같은 buildProfile·computeRouteStats 재사용).
 * 점이 2개 미만이거나 좌표·고도가 숫자가 아닌 점이 있으면 null.
 */
export const computePlanStats = (path: ElevatedPoint[]): RouteStats | null => {
  if (path.length < MIN_PATH_POINTS || !path.every(isValidPoint)) {
    return null;
  }

  const profile = buildProfile(
    path,
    path.map((point) => point.elevation),
  );

  return computeRouteStats(profile);
};
