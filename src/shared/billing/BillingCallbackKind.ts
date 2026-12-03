/** 결제창(빌링 인증)에서 돌아온 주소의 해석 결과 종류 */
export enum BillingCallbackKind {
  /** 결제 관련 쿼리가 없다 */
  NONE = 'NONE',
  /** 인증 성공 — authKey·customerKey로 billing-confirm을 부른다 */
  SUCCESS = 'SUCCESS',
  /** 인증 실패·취소, 또는 성공 주소의 값이 잘못됐다 */
  FAIL = 'FAIL',
}
