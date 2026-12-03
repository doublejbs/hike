import type { CloudConfigResult } from '@shared/cloud/CloudConfig';
import { parseCloudConfig } from '@shared/cloud/CloudConfig';

/**
 * renderer(데스크탑·웹 공용)의 서버(Supabase) 설정 검증 결과. 빌드 시 레포 루트 .env*의 VITE_* 값이 정적으로 치환된다.
 * ok가 false면 issues로 설정 안내 화면을 보여준다.
 */
export const CLOUD_CONFIG_RESULT: CloudConfigResult = parseCloudConfig({
  url: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
  providers: import.meta.env.VITE_AUTH_PROVIDERS,
});

/** 검증된 Supabase origin. 설정이 없거나 잘못되면 null */
export const getCloudOrigin = (): string | null =>
  CLOUD_CONFIG_RESULT.ok ? CLOUD_CONFIG_RESULT.config.origin : null;
