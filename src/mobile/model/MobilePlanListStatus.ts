/** 계획 탭 목록 화면 상태 */
export enum MobilePlanListStatus {
  LOADING = 'loading',
  EMPTY = 'empty',
  ERROR = 'error',
  READY = 'ready',
  /** 비로그인: 목록 대신 로그인 안내 (F12-A) */
  SIGNED_OUT = 'signed-out',
  /** 오프라인이거나 목록을 불러오지 못했을 때 기기에 저장한 오프라인 팩의 계획 목록 (F32) */
  OFFLINE_PACKS = 'offline-packs',
}
