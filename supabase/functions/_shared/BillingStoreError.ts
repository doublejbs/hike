/**
 * DB 접근 실패. 메시지·세부 내용(값이 섞일 수 있음)은 담지 않고 PostgreSQL/PostgREST 오류 코드만 담는다.
 */
export class BillingStoreError extends Error {
  readonly code: string;

  constructor(code: string) {
    super('BILLING_STORE_ERROR');
    this.name = 'BillingStoreError';
    this.code = code;
  }
}
