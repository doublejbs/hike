/** 결제 선점 RPC(ridgeline_billing_claim_first_payment·claim_renewal_payment) 결과 */
export enum PaymentClaimResult {
  /** PENDING 행을 넣었다 */
  CLAIMED = 'CLAIMED',
  /** customerKey가 이 계정 것이 아니다 (첫 결제) */
  CUSTOMER_KEY_MISMATCH = 'CUSTOMER_KEY_MISMATCH',
  /** 새 구독 허용 조건이 아니다 (첫 결제) */
  ALREADY_SUBSCRIBED = 'ALREADY_SUBSCRIBED',
  /** 그 계정에 진행 중(PENDING) 결제가 있다 */
  PAYMENT_IN_PROGRESS = 'PAYMENT_IN_PROGRESS',
  /** 같은 날짜 주문의 시도 번호(0–9)를 다 썼다 */
  ATTEMPTS_EXHAUSTED = 'ATTEMPTS_EXHAUSTED',
  /** 갱신 실행의 점유를 잃었다 (갱신) */
  LEASE_LOST = 'LEASE_LOST',
}
