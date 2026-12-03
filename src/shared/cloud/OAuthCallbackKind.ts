/** OAuth 콜백 URL 해석 결과 종류 */
export enum OAuthCallbackKind {
  /** 세션으로 교환할 인가 코드가 있다 */
  CODE = 'code',
  /** 공급자·Supabase가 오류를 돌려줬거나 코드 형식이 잘못됐다 */
  ERROR = 'error',
  /** OAuth 관련 쿼리가 없다 */
  NONE = 'none',
}
