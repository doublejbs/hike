/** NEEDS_REVIEW로 닫은 결제의 사유 (payments.failure_code·로그 code) */
export enum ReviewReason {
  /** 승인 금액이 요청 금액(서버 요금)과 다르다 */
  AMOUNT_MISMATCH = 'AMOUNT_MISMATCH',
  /** 갱신 승인이 확인됐지만 구독이 이미 해지·만료됐다 */
  SUBSCRIPTION_NOT_ACTIVE = 'SUBSCRIPTION_NOT_ACTIVE',
  /** 결제의 주기·금액이 현재 구독과 다르다 */
  INTERVAL_MISMATCH = 'INTERVAL_MISMATCH',
  /** 첫 결제 승인이 확인됐지만 새 구독을 만들 수 없는 상태다 (다른 구독이 진행 중) */
  SUBSCRIPTION_NOT_STARTABLE = 'SUBSCRIPTION_NOT_STARTABLE',
}
