/** 인증 상태 알림 종류 (supabase-js onAuthStateChange 이벤트 중 계정 상태에 쓰는 것) */
export enum AuthChangeKind {
  /** 로그인 (이 탭의 교환·다른 탭 로그인) */
  SIGNED_IN = 'signed-in',
  /** 로그아웃 (명시적 로그아웃·다른 탭 로그아웃·갱신 실패) */
  SIGNED_OUT = 'signed-out',
  /** 토큰 자동 갱신 — 이미 열린 같은 계정의 정보만 갱신하고 세션을 새로 열지 않는다 */
  TOKEN_REFRESHED = 'token-refreshed',
  /** 사용자 정보 변경 — TOKEN_REFRESHED와 같게 다룬다 */
  USER_UPDATED = 'user-updated',
}
