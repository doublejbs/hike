import { parseCloudConfig } from './CloudConfig';

/**
 * 빌드 설정(electron.vite.config.ts·vite.web.config.ts)이 loadEnv 결과에서 CSP connect-src에 넣을 Supabase origin을 구한다.
 * 설정이 없거나 잘못되면(키 포함) undefined — CSP에 아무것도 더하지 않는다.
 */
export const resolveCloudOrigin = (env: Record<string, string | undefined>): string | undefined => {
  const result = parseCloudConfig({
    url: env.VITE_SUPABASE_URL,
    anonKey: env.VITE_SUPABASE_ANON_KEY,
    providers: env.VITE_AUTH_PROVIDERS,
  });

  return result.ok ? result.config.origin : undefined;
};
