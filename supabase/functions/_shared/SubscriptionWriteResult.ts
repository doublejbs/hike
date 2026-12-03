/** 구독 행 compare-and-set 쓰기 결과 */
export enum SubscriptionWriteResult {
  /** 반영됨 (version + 1) */
  APPLIED = 'APPLIED',
  /** 버전·점유 토큰이 다르거나 행이 없음(또는 만들려는데 이미 있음) — 다시 읽어 판단한다 */
  CONFLICT = 'CONFLICT',
  /** 갱신 스케줄러가 점유 중 (REQUEST 모드) — 잠시 뒤 다시 */
  LEASED = 'LEASED',
}
