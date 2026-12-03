import type { GeoPoint } from './GeoPoint';

export interface Mountain {
  id: string;
  name: string;
  nameEn?: string;
  /** 정상 고도 (m) */
  elevation: number;
  region: string;
  summit: GeoPoint;
}
