/** public.payments.status */
export enum PaymentStatus {
  /** 청구 전에 넣는 행 (승인 응답을 못 받으면 이 상태로 남아 다음 실행에서 orderId로 조회한다) */
  PENDING = 'PENDING',
  /** 승인 완료 */
  DONE = 'DONE',
  /** 실패 */
  FAILED = 'FAILED',
  /**
   * 승인은 났지만 구독에 반영할 수 없음 (금액 불일치, 구독이 이미 끝남·해지됨, 주기 불일치).
   * 자동 환불하지 않고 운영자가 확인한다 (로그 이벤트 payment_needs_review, docs/ServerSetup.md 조회 SQL)
   */
  NEEDS_REVIEW = 'NEEDS_REVIEW',
}
