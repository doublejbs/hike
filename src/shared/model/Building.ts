import type { GeoPoint } from './GeoPoint';

/** OSM 건물 외곽선 */
export interface Building {
  /** `way/<osm id>` */
  id: string;
  name?: string;
  /** 닫힌 외곽 링 (첫 점 = 끝 점) */
  ring: GeoPoint[];
  /** 높이 (m). OSM height 또는 building:levels × 3, 없으면 기본값 */
  height: number;
}
