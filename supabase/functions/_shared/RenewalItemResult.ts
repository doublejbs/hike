/** 갱신 실행에서 한 건(점유한 구독 또는 오래된 PENDING)을 처리한 결과. billing-renew 응답 요약은 이 값으로만 센다 */
export enum RenewalItemResult {
  /** 청구(또는 남은 PENDING 승인 확인)로 다음 주기로 넘어감 */
  CHARGED = 'CHARGED',
  /** 청구 실패를 구독에 반영함 (PAST_DUE·EXPIRED) */
  FAILED = 'FAILED',
  /** 기간이 끝난 해지 예약을 EXPIRED로 바꿈 */
  EXPIRED = 'EXPIRED',
  /** 오래된 PENDING을 조회해 닫음 (첫 결제 반영·실패 확정 등) */
  RESOLVED = 'RESOLVED',
  /** 승인됐지만 구독에 그대로 반영할 수 없어 NEEDS_REVIEW로 닫음 */
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  /** 처리하지 않고 넘김 (점유 해제·점유 상실·조회 실패·이미 닫힘·오류) */
  SKIPPED = 'SKIPPED',
}
