/** VITE_TOSS_CLIENT_KEY 검증 결과 */
export enum TossClientKeyStatus {
  /** API 개별 연동 클라이언트 키 형식 (test_ck_·live_ck_) */
  OK = 'OK',
  /** 값이 없다 */
  MISSING = 'MISSING',
  /** 형식이 다르다 (결제위젯 키 test_gck_·live_gck_ 포함) */
  INVALID = 'INVALID',
  /** 시크릿 키(_sk_·_gsk_)가 들어 있다 — build·dev를 실패시켜야 한다 */
  SECRET_KEY = 'SECRET_KEY',
}
