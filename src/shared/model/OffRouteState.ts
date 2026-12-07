/** 경로 이탈 판정 상태 */
export enum OffRouteState {
  /** 경로 위 */
  ON_ROUTE = 'ON_ROUTE',
  /** 이탈 의심 (기준 이상 거리가 아직 30초 미만) */
  SUSPECT = 'SUSPECT',
  /** 이탈 */
  OFF_ROUTE = 'OFF_ROUTE',
}
