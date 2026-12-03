/** public.payments.kind — 어떤 청구인지 (PENDING이 남았을 때 결과를 어디에 반영할지 정한다) */
export enum PaymentKind {
  /** billing-confirm의 첫 결제 (성공하면 구독을 새로 만든다) */
  FIRST = 'FIRST',
  /** billing-renew의 갱신 청구 (성공하면 다음 주기로 넘긴다) */
  RENEWAL = 'RENEWAL',
}
