import type { GeoPoint } from '@shared/model/GeoPoint';

/** 등산로 그래프 노드에 스냅된 경유점. nodeId가 null이면 그래프 밖(가져온 경로)이다 */
export interface SnappedWaypoint {
  nodeId: string | null;
  point: GeoPoint;
}
