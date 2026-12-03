/** WGS84 좌표 (도 단위) */
export interface GeoPoint {
  lng: number;
  lat: number;
}

/** 고도(m)가 포함된 좌표 */
export interface ElevatedPoint extends GeoPoint {
  elevation: number;
}
