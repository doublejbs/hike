/**
 * 구독 행 쓰기의 점유(갱신 스케줄러 lease) 처리 방식. 모든 모드는 version compare-and-set을 함께 한다.
 */
export enum SubscriptionWriteMode {
  /** 갱신 스케줄러: 자기 점유 토큰이 그대로일 때만 쓰고 점유를 푼다 */
  RENEWAL_LEASE = 'RENEWAL_LEASE',
  /** 사용자 요청·웹훅(해지·재개·빌링키 삭제): 갱신 스케줄러가 점유 중이면 쓰지 않는다(LEASED) */
  REQUEST = 'REQUEST',
  /** 첫 결제 결과 반영: 점유와 상관없이 쓰고 점유를 푼다. 행 생성(기대 버전 없음)은 이 모드만 */
  PAYMENT = 'PAYMENT',
}
