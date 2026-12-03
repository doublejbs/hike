import type { CloudConfigResult } from '@shared/cloud/CloudConfig';
import { parseCloudConfig } from '@shared/cloud/CloudConfig';

/**
 * main 프로세스의 서버(Supabase) 설정. electron-vite가 빌드 시 레포 루트 .env*의 VITE_* 값을 그대로 박아 넣는다
 * (main의 기본 envPrefix는 MAIN_VITE_·VITE_). 정적 치환되도록 import.meta.env.VITE_* 를 직접 읽는다.
 */
export const MAIN_CLOUD_CONFIG: CloudConfigResult = parseCloudConfig({
  url: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
  providers: import.meta.env.VITE_AUTH_PROVIDERS,
});

/** 검증된 Supabase origin. 설정이 없거나 잘못되면 null (로그인 거부, CSP에 더하지 않음) */
export const getMainCloudOrigin = (): string | null =>
  MAIN_CLOUD_CONFIG.ok ? MAIN_CLOUD_CONFIG.config.origin : null;
