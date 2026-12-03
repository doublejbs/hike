import type { GeoPoint } from './GeoPoint';

export interface GeocodeResult {
  id: string;
  name: string;
  /** 전체 주소 표기 */
  label: string;
  /** OSM 분류 (예: peak, mountain_range) */
  category: string;
  point: GeoPoint;
}
