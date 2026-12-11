/** 웹 결제창용 포트원 클라이언트 값(VITE_PORTONE_STORE_ID·VITE_PORTONE_CHANNEL_KEY) 검증 결과 */
export enum PortOneClientValueStatus {
  /** 형식이 맞다 (store-<uuid>·channel-key-<uuid>) */
  OK = 'OK',
  /** 값이 없다 — 구독 화면은 "결제가 아직 준비되지 않았습니다" */
  MISSING = 'MISSING',
  /** 비어 있지 않은데 형식이 다르다 (API Secret 등을 잘못 넣음) — build·dev를 실패시켜야 한다 */
  INVALID = 'INVALID',
}
