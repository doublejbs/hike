/** 로그인한 사용자 (화면 표시용). 토큰은 담지 않는다 */
export interface AccountUser {
  id: string;
  /** 공급자 프로필 이름. 없으면 null */
  displayName: string | null;
  email: string | null;
}
