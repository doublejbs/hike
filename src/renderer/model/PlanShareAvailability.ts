/** 지금 경로로 공유 링크 창을 열 수 있는지 (F31) */
export enum PlanShareAvailability {
  /** 로그인 필요 */
  SIGNED_OUT = 'SIGNED_OUT',
  /** 내 계정에 저장한 계획이 아님 (저장 전·기기 계획·공유받은 계획) */
  UNSAVED = 'UNSAVED',
  READY = 'READY',
}
