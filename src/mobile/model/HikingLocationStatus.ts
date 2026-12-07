/** 계획 상세(현재 위치 화면)의 위치 감시 상태 */
export enum HikingLocationStatus {
  /** 권한을 묻는 중 */
  REQUESTING = 'requesting',
  /** 권한 거부 — 안내 + 다시 시도 */
  DENIED = 'denied',
  /** 대략적 위치만 허용 — 정확한 위치 안내 + 다시 시도 */
  APPROXIMATE_ONLY = 'approximate-only',
  /** 감시를 시작하지 못함(위치 서비스 꺼짐 포함) — 안내 + 다시 시도 */
  FAILED = 'failed',
  /** 위치 감시 중 */
  WATCHING = 'watching',
}
