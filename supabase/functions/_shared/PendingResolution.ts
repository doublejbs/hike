/** PENDING으로 남은 결제를 포트원에 주문번호(paymentId)로 조회한 결과 */
export enum PendingResolution {
  /** 승인 완료 (금액 일치) */
  DONE = 'DONE',
  /** 승인됐지만 그대로 반영할 수 없음(금액 다름·일부 취소·테스트 채널) — 사유와 함께 NEEDS_REVIEW로 닫는다 (실패로 닫지 않음) */
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  /** 결제가 없거나 실패·취소됨 — FAILED로 닫는다 */
  FAILED = 'FAILED',
  /** 아직 알 수 없음(조회 실패·진행 중) — PENDING 그대로 두고 다음 실행에서 다시 본다 */
  UNRESOLVED = 'UNRESOLVED',
}
