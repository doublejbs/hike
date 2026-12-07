/** 모바일에서 읽는 빌드 시 환경 변수 (renderer ViteEnv.d.ts의 ImportMetaEnv에 더한다) */
interface ImportMetaEnv {
  /** 배포된 공개 웹 주소 — 개인정보처리방침·이용약관·국내 등산로 타일 주소의 기준 */
  readonly VITE_PUBLIC_SITE_URL?: string;
}

/** 앱 버전 (package.json version — vite.mobile.config.ts의 define이 빌드 시 넣는다) */
declare const __APP_VERSION__: string;
