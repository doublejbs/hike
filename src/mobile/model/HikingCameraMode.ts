/** 계획 상세 지도 시점을 누가 정하는지 (docs/MobileSpec.md 14.1) */
export enum HikingCameraMode {
  /** 위치 전 — 경로 전체를 보이는 영역에 맞춘다 */
  FIT_ROUTE = 'fit-route',
  /** 위치를 받음 — 내 위치를 따라간다 */
  FOLLOW = 'follow',
  /** 사용자가 지도를 움직임 — 시점을 바꾸지 않는다 */
  FREE = 'free',
}
