/** 탈출로 분석의 하산 지점 종류 (F28) */
export enum ExitKind {
  /** 주차장 POI에서 가장 가까운 등산로 노드 */
  PARKING = 'PARKING',
  /** 현재 경로의 출발 지점 */
  ROUTE_START = 'ROUTE_START',
  /** 현재 경로의 도착 지점 */
  ROUTE_END = 'ROUTE_END',
  /** 고도가 낮은 등산로 끝 (차수 1 노드) */
  TRAIL_END = 'TRAIL_END',
}
