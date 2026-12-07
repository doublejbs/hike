import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig, loadEnv } from 'vite';
import { assertClientSafeCloudEnv } from './src/shared/cloud/CloudBuildGuard';
import { resolveCloudOrigin } from './src/shared/cloud/CloudEnvOrigin';
import { buildMobileContentSecurityPolicy } from './src/shared/security/ContentSecurityPolicy';
import { buildTrailTileBaseUrl } from './src/shared/validation/PublicSiteUrl';

/** .env·.env.local(VITE_SUPABASE_URL 등)을 읽는 위치: root(src/mobile)가 아니라 레포 루트 */
const ENV_DIR = resolve('.');
const CLIENT_ENV_PREFIX = 'VITE_';

/** 설정 탭에 보이는 앱 버전 (package.json version) */
const readAppVersion = (): string => {
  const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version?: unknown };

  return typeof packageJson.version === 'string' ? packageJson.version : '0.0.0';
};

/**
 * 공개 웹 주소(VITE_PUBLIC_SITE_URL)의 origin. 등산로 타일을 이 주소에서 받으므로 CSP connect-src에 더한다.
 * 데스크탑과 같은 검증(https만, 사용자 정보·쿼리·해시 없음)을 통과한 값만 쓰고, 아니면 undefined.
 */
const resolvePublicSiteOrigin = (env: Record<string, string | undefined>): string | undefined => {
  const trailTileBaseUrl = buildTrailTileBaseUrl(env.VITE_PUBLIC_SITE_URL);

  if (trailTileBaseUrl === null) {
    return undefined;
  }

  return new URL(trailTileBaseUrl).origin;
};

/**
 * 모바일 빌드의 index.html에 모바일용 CSP meta 태그를 넣는다.
 * cloudOrigin(검증된 Supabase origin)·publicSiteOrigin(검증된 공개 웹 origin)이 있으면 connect-src에 더한다.
 */
const injectMobileCsp = (cloudOrigin: string | undefined, publicSiteOrigin: string | undefined): Plugin => ({
  name: 'ridgeline-mobile-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: buildMobileContentSecurityPolicy(cloudOrigin, publicSiteOrigin),
      },
      injectTo: 'head-prepend',
    },
  ],
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ENV_DIR, CLIENT_ENV_PREFIX);

  // 비밀 키는 VITE_* 정적 치환으로 번들에 남으므로 빌드를 시작하지 않는다 (메시지에 키 값 없음)
  assertClientSafeCloudEnv(env);

  // 설정이 없거나 잘못되면 undefined — CSP에 아무것도 더하지 않는다
  const cloudOrigin = resolveCloudOrigin(env);
  const publicSiteOrigin = resolvePublicSiteOrigin(env);

  return {
    root: resolve('src/mobile'),
    envDir: ENV_DIR,
    envPrefix: CLIENT_ENV_PREFIX,
    base: './',
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        '@renderer': resolve('src/renderer'),
        '@web': resolve('src/web'),
        '@mobile': resolve('src/mobile'),
      },
    },
    define: { __APP_VERSION__: JSON.stringify(readAppVersion()) },
    plugins: [react(), injectMobileCsp(cloudOrigin, publicSiteOrigin)],
    build: {
      outDir: resolve('dist-mobile'),
      emptyOutDir: true,
      // MapLibre·three.js를 포함한 렌더러 청크가 크다 (웹과 같은 기준)
      chunkSizeWarningLimit: 3_000,
    },
  };
});
