/** 계정(로그인) 상태 */
export enum AccountStatus {
  /** 서버 설정이 없거나 잘못됨 — 설정 안내 화면 */
  UNCONFIGURED = 'unconfigured',
  /** 저장된 세션·웹 로그인 콜백 확인 중 */
  CHECKING = 'checking',
  /** 세션 없음 — 비로그인 상태로 본 화면 (로그인은 로그인 창 — F12-A) */
  SIGNED_OUT = 'signed-out',
  /** 로그인 진행 중 (브라우저 대기·세션 교환) */
  SIGNING_IN = 'signing-in',
  SIGNED_IN = 'signed-in',
}
