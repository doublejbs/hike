/** renderer·웹에서 읽는 빌드 시 환경 변수 (레포 루트 .env.local, 형식은 .env.example) */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_AUTH_PROVIDERS?: string;
  /** 토스페이먼츠 API 개별 연동 클라이언트 키 (test_ck_·live_ck_, 웹 결제창용) */
  readonly VITE_TOSS_CLIENT_KEY?: string;
}
