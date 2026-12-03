/**
 * 결제 Edge Function이 `{ code }`로 내려보내는 오류 코드와 클라이언트 자체 오류 코드.
 * 서버 사본: supabase/functions/_shared/BillingErrorCode.ts — 값이 같아야 한다.
 */
export enum BillingErrorCode {
  /** 이미 유효한 구독이 있다 (이중 결제 방지) */
  ALREADY_SUBSCRIBED = 'ALREADY_SUBSCRIBED',
  /** 해지·재개할 구독이 없다 */
  NOT_SUBSCRIBED = 'NOT_SUBSCRIBED',
  /** 요청 본문이 잘못됐다 */
  INVALID_REQUEST = 'INVALID_REQUEST',
  /** 결제창에서 돌아온 주소의 값이 잘못됐다 */
  INVALID_CALLBACK = 'INVALID_CALLBACK',
  /** customerKey가 이 계정 것이 아니다 */
  CUSTOMER_KEY_MISMATCH = 'CUSTOMER_KEY_MISMATCH',
  /** 카드사가 결제를 거절했다 */
  CARD_REJECTED = 'CARD_REJECTED',
  /** 그 밖의 결제 실패 */
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  /** 사용자가 결제창을 닫았다 (오류로 보이지 않게 조용히 닫는다) */
  USER_CANCELED = 'USER_CANCELED',
  /** 결제 설정(키 등)이 준비되지 않았다 */
  NOT_CONFIGURED = 'NOT_CONFIGURED',
  /** 로그인이 필요하거나 만료됐다 */
  UNAUTHORIZED = 'UNAUTHORIZED',
  /** 서버에 연결하지 못했다 */
  NETWORK = 'NETWORK',
  /** 알 수 없는 오류 */
  UNKNOWN = 'UNKNOWN',
}
