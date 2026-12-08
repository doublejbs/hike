/** 서버 연동 오류 분류 (화면에는 종류별 한글 문구만 보여 준다) */
export enum CloudErrorKind {
  NETWORK = 'network',
  /** 세션 만료(401·JWT 오류·세션 없음) → 비로그인 상태로 돌아가 로그인 창을 연다 */
  AUTH_EXPIRED = 'auth-expired',
  /** 권한 없음(403·42501 — grant·RLS 설정 문제). 로그아웃하지 않고 안내만 한다 */
  FORBIDDEN = 'forbidden',
  /** 계정당 개수 제한 초과 (마이그레이션의 한도 트리거) */
  LIMIT_EXCEEDED = 'limit-exceeded',
  /** 크기 제한 check 제약 위반 */
  TOO_LARGE = 'too-large',
  UNKNOWN = 'unknown',
}
