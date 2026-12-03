/** 갱신 스케줄러(billing-renew)가 구독 한 건에 할 일 */
export enum RenewalAction {
  /** 아무것도 하지 않는다 */
  SKIP = 'SKIP',
  /** 해지 예약 구독의 기간이 끝났다 — EXPIRED로 바꾸고 빌링키를 지운다 */
  EXPIRE = 'EXPIRE',
  /** 청구 시각이 됐다 — 다음 주기 금액을 청구한다 */
  CHARGE = 'CHARGE',
}
