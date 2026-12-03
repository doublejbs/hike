/** 구독 상태 (서버 사본: supabase/functions/_shared/SubscriptionStatus.ts — 값이 같아야 한다) */
export enum SubscriptionStatus {
  /** 정상 */
  ACTIVE = 'ACTIVE',
  /** 해지 예약 — 기간 끝까지 사용, 다음 청구 없음 */
  CANCELED = 'CANCELED',
  /** 갱신 결제 실패, 재시도 중 (유예 기간 동안 사용) */
  PAST_DUE = 'PAST_DUE',
  /** 끝 */
  EXPIRED = 'EXPIRED',
}
