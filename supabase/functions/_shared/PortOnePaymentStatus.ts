/**
 * 포트원 V2 결제 건 상태 원문 (결제 조회 응답의 status — OpenAPI 스키마 Payment 판별자).
 * 응답은 결제 완료 대기를 PAY_PENDING으로 보내고, 검색 필터용 PaymentStatus enum은 PENDING으로 적는다 — 둘 다 받는다.
 */
export enum PortOnePaymentStatus {
  READY = 'READY',
  PAY_PENDING = 'PAY_PENDING',
  PENDING = 'PENDING',
  VIRTUAL_ACCOUNT_ISSUED = 'VIRTUAL_ACCOUNT_ISSUED',
  PAID = 'PAID',
  FAILED = 'FAILED',
  PARTIAL_CANCELLED = 'PARTIAL_CANCELLED',
  CANCELLED = 'CANCELLED',
}
