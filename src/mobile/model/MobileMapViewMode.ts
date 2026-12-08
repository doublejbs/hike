/** 계획 상세 지도 보기 방식 (docs/MobileSpec.md 15) */
export enum MobileMapViewMode {
  /** 평면 지도 — pitch 0, 지형 없음 (기본) */
  FLAT_2D = 'flat-2d',
  /** 3D 지형 — 기울여 보고, DEM 지형을 켠다 */
  TERRAIN_3D = 'terrain-3d',
}
