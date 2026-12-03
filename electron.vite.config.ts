import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';
import { loadEnv } from 'vite';
import { assertClientSafeCloudEnv } from './src/shared/cloud/CloudBuildGuard';
import { resolveCloudOrigin } from './src/shared/cloud/CloudEnvOrigin';
import { buildContentSecurityPolicy } from './src/shared/security/ContentSecurityPolicy';

const CERT_KEY_PATH = resolve('.cert/key.pem');
const CERT_PATH = resolve('.cert/cert.pem');
/** .env·.env.local(VITE_SUPABASE_URL 등)을 읽는 위치: 레포 루트 (main·renderer·웹 공통) */
const ENV_DIR = resolve('.');
const CLIENT_ENV_PREFIX = 'VITE_';

// 로컬 dev 서버는 HTTPS로 띄운다. 인증서가 없으면 `npm run cert`로 발급한다.
const readHttpsOptions = () => {
  if (!existsSync(CERT_KEY_PATH) || !existsSync(CERT_PATH)) {
    return undefined;
  }

  return { key: readFileSync(CERT_KEY_PATH), cert: readFileSync(CERT_PATH) };
};

/**
 * production 빌드의 index.html에 CSP meta 태그를 넣는다. cloudOrigin(검증된 Supabase origin)이 있으면 connect-src에 더한다.
 * file:// 문서에는 main 프로세스의 응답 헤더(onHeadersReceived)가 적용되지 않을 수 있어 함께 둔다.
 * dev 서버(serve)에는 적용하지 않는다 — dev 완화 정책은 main 프로세스 헤더가 담당한다.
 */
const injectProductionCsp = (cloudOrigin: string | undefined): Plugin => ({
  name: 'ridgeline-production-csp',
  apply: (_config, { command }) => command === 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: buildContentSecurityPolicy([], cloudOrigin),
      },
      injectTo: 'head-prepend',
    },
  ],
});

const CERT_MISSING_WARNING =
  '[RIDGELINE] .cert/ 인증서가 없어 렌더러 dev 서버를 HTTP로 띄웁니다. `npm run cert`로 로컬 인증서를 발급하면 HTTPS로 뜹니다.';

const alias = {
  '@shared': resolve('src/shared'),
  '@renderer': resolve('src/renderer'),
};

export default defineConfig(({ command, mode }) => {
  const https = readHttpsOptions();
  const env = loadEnv(mode, ENV_DIR, CLIENT_ENV_PREFIX);

  // 비밀 키는 VITE_* 정적 치환으로 번들에 남으므로 build·serve 모두 시작하지 않는다 (메시지에 키 값 없음)
  assertClientSafeCloudEnv(env);

  // 설정이 없거나 잘못되면 undefined — CSP에 아무것도 더하지 않는다
  const cloudOrigin = resolveCloudOrigin(env);

  // build에는 dev 서버가 없으므로 serve 명령에서만 알린다
  if (command === 'serve' && !https) {
    console.warn(CERT_MISSING_WARNING);
  }

  return {
    main: {
      resolve: { alias },
      // main도 VITE_SUPABASE_* 를 읽는다 (electron-vite main 기본 envPrefix: MAIN_VITE_·VITE_)
      envDir: ENV_DIR,
      build: {
        lib: { entry: resolve('src/main/Main.ts'), formats: ['es'], fileName: () => 'Main.js' },
      },
    },
    preload: {
      resolve: { alias },
      // preload도 VITE_PUBLIC_SITE_URL(개인정보처리방침 링크)을 읽는다 (preload 기본 envPrefix: PRELOAD_VITE_·VITE_)
      envDir: ENV_DIR,
      build: {
        // sandbox 환경의 preload는 CommonJS여야 한다.
        lib: { entry: resolve('src/preload/Preload.ts'), formats: ['cjs'], fileName: () => 'Preload.cjs' },
      },
    },
    renderer: {
      root: resolve('src/renderer'),
      // root가 src/renderer여도 레포 루트의 .env*를 읽는다 (renderer 기본 envPrefix: RENDERER_VITE_·VITE_)
      envDir: ENV_DIR,
      resolve: { alias },
      plugins: [react(), injectProductionCsp(cloudOrigin)],
      server: { https },
      build: {
        rolldownOptions: { input: resolve('src/renderer/index.html') },
      },
    },
  };
});
