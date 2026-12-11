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
  /** 승인된 결제가 테스트 채널(SelectedChannelType TEST)에서 났다 — 실결제가 아니므로 성공으로 보지 않는다 */
  TEST_CHANNEL = 'TEST_CHANNEL',
  /** 조회한 결제의 빌링키가 이번에 청구한 빌링키와 다르다 (미리 결제된 paymentId 등) */
  PAYMENT_BILLING_KEY_MISMATCH = 'PAYMENT_BILLING_KEY_MISMATCH',
}
