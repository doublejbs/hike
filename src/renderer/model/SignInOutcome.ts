/** 로그인 시도 결과 */
export enum SignInOutcome {
  SIGNED_IN = 'signed-in',
  /** 시간 초과 등으로 콜백을 받지 못함 */
  CANCELLED = 'cancelled',
  FAILED = 'failed',
  /** 사용자가 취소했거나 새 시도가 시작돼 이 시도의 결과를 버림 */
  SUPERSEDED = 'superseded',
}
