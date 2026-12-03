/** updateSubscription의 decide가 고르는 동작 */
export enum UpdateDecisionKind {
  /** 이 내용으로 쓴다 (읽은 version으로 compare-and-set) */
  WRITE = 'WRITE',
  /** 쓰지 않고 진행한다 */
  SKIP = 'SKIP',
  /** 이 응답으로 끝낸다 */
  STOP = 'STOP',
}
