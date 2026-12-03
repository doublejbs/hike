/** 플랫폼별 결제 시작 방식 */
export enum BillingCheckoutMode {
  /** 웹: 이 페이지에서 토스페이먼츠 결제창(빌링 인증)을 연다 */
  IN_APP = 'IN_APP',
  /** 데스크탑: 웹 버전의 구독 화면을 시스템 브라우저로 연다 (앱 안에서 결제창을 열지 않는다) */
  EXTERNAL_SITE = 'EXTERNAL_SITE',
}
