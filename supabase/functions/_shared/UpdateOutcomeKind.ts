/** updateSubscription 결과 */
export enum UpdateOutcomeKind {
  /** 썼다 */
  WRITTEN = 'WRITTEN',
  /** decide가 쓰지 않기로 했다 */
  SKIPPED = 'SKIPPED',
  /** decide가 고른 응답, 또는 점유 중·충돌 지속으로 UNKNOWN */
  STOPPED = 'STOPPED',
}
