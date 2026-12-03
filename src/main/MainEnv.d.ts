/** main·preload에서 읽는 빌드 시 환경 변수 (electron-vite가 import.meta.env.VITE_* 를 정적으로 치환한다) */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_AUTH_PROVIDERS?: string;
  /** 배포된 웹 주소 (선택, https). 데스크탑 로그인 화면의 개인정보처리방침 링크에 쓴다 */
  readonly VITE_PUBLIC_SITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
