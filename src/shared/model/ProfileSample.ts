import type { GeoPoint } from './GeoPoint';

/** 고도 프로파일의 한 표본 */
export interface ProfileSample {
  point: GeoPoint;
  /** 출발점으로부터의 수평 누적 거리 (m) */
  distance: number;
  /** 고도 (m) */
  elevation: number;
}
