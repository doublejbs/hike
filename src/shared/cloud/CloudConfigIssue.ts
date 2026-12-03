/** 서버 설정이 쓸 수 없는 이유 (설정 안내 화면이 어떤 변수를 고쳐야 하는지 보여 준다) */
export enum CloudConfigIssue {
  /** VITE_SUPABASE_URL 없음 */
  MISSING_URL = 'missing-url',
  /** VITE_SUPABASE_URL 형식 오류 (https 아님·경로·쿼리·사용자 정보 등) */
  INVALID_URL = 'invalid-url',
  /** VITE_SUPABASE_ANON_KEY 없음 */
  MISSING_ANON_KEY = 'missing-anon-key',
  /** VITE_SUPABASE_ANON_KEY 형식 오류 (공백 포함·길이) */
  INVALID_ANON_KEY = 'invalid-anon-key',
  /** VITE_SUPABASE_ANON_KEY 가 서버 전용 키 (sb_secret_ 또는 role이 anon이 아닌 JWT — service_role 등) */
  SECRET_KEY = 'secret-key',
}
