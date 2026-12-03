import type { ElevatedPoint, GeoPoint } from './GeoPoint';
import type { Mountain } from './Mountain';

/** 저장 가능한 등산 계획 */
export interface RoutePlan {
  id: string;
  name: string;
  mountain: Mountain;
  /** 사용자가 찍은(스냅된) 경유점 */
  waypoints: GeoPoint[];
  /** 경유점을 등산로로 이은 전체 경로 (고도 포함) */
  path: ElevatedPoint[];
  /** 출발 일시 ISO 8601 */
  departure: string;
  memo: string;
  createdAt: string;
  updatedAt: string;
}
