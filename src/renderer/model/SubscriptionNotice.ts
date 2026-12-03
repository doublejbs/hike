/** 구독 화면 위쪽에 보여 줄 안내 (오류가 아닌 결과·맥락) */
export enum SubscriptionNotice {
  /** 결제를 마치고 구독을 시작했다 */
  CONFIRMED = 'CONFIRMED',
  /** 해지를 예약했다 (ACTIVE — 기간 끝까지 사용) */
  CANCELED = 'CANCELED',
  /** 결제 재시도 중(PAST_DUE)에 해지해 구독이 바로 끝났다 */
  ENDED = 'ENDED',
  /** 구독을 다시 이어 간다 */
  RESUMED = 'RESUMED',
  /** 데스크탑: 브라우저에서 웹 구독 화면을 열었다 */
  EXTERNAL_OPENED = 'EXTERNAL_OPENED',
  /** 무료 계정의 계획 저장 한도에 닿아 구독 화면을 열었다 */
  PLAN_LIMIT = 'PLAN_LIMIT',
}
