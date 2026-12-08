/** 계획 탭 목록 화면 상태 */
export enum MobilePlanListStatus {
  LOADING = 'loading',
  EMPTY = 'empty',
  ERROR = 'error',
  READY = 'ready',
  /** 비로그인: 목록 대신 로그인 안내 (F12-A) */
  SIGNED_OUT = 'signed-out',
}
