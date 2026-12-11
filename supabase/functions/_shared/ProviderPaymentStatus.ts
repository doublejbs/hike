/** 결제 대행사 결제 상태를 결제 처리 단계가 쓰는 뜻으로 정규화한 값 (payments.failure_code에 그대로 남을 수 있다) */
export enum ProviderPaymentStatus {
  /** 승인 완료 */
  PAID = 'PAID',
  /** 아직 결과가 없다 (준비·대기·가상계좌 발급) — PENDING을 닫지 않는다 */
  IN_PROGRESS = 'IN_PROGRESS',
  /** 결제 실패 */
  FAILED = 'FAILED',
  /** 전액 취소 */
  CANCELLED = 'CANCELLED',
  /** 승인됐던 결제의 일부가 취소됨 — 운영자 확인이 필요하다 */
  PARTIAL_CANCELLED = 'PARTIAL_CANCELLED',
}
