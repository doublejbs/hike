import type { ElevatedPoint } from '../../model/GeoPoint';

/** 경로에 고도 정보가 있는지 — 모든 점의 고도가 0이면 고도를 받지 못한 채 저장·가져온 경로로 본다 */
export const hasPathElevation = (path: readonly ElevatedPoint[]): boolean =>
  path.some((point) => point.elevation !== 0);
