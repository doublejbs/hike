/** 지명 검색 결과로 지도를 옮기는 방식 */
export enum PlaceCameraMoveKind {
  /** 장소 범위에 맞춘다 */
  FIT_BOUNDS = 'fit-bounds',
  /** 장소 점으로 날아간다 */
  FLY_TO = 'fly-to',
}
