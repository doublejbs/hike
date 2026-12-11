/** renderer·웹에서 읽는 빌드 시 환경 변수 (레포 루트 .env.local, 형식은 .env.example) */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_AUTH_PROVIDERS?: string;
  /** 포트원 Store ID (store-<uuid>, 웹 결제창용) */
  readonly VITE_PORTONE_STORE_ID?: string;
  /** 포트원 채널 키 (channel-key-<uuid>, 웹 결제창용) */
  readonly VITE_PORTONE_CHANNEL_KEY?: string;
}
