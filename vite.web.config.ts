import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig, loadEnv } from 'vite';
import { createTrailTilesPlugin } from './scripts/trail-tiles/TrailTilesVitePlugin';
import { assertClientSafeCloudEnv } from './src/shared/cloud/CloudBuildGuard';
import { resolveCloudOrigin } from './src/shared/cloud/CloudEnvOrigin';
import { buildWebContentSecurityPolicy } from './src/shared/security/ContentSecurityPolicy';

const CERT_KEY_PATH = resolve('.cert/key.pem');
const CERT_PATH = resolve('.cert/cert.pem');
/** .env·.env.local(VITE_SUPABASE_URL 등)을 읽는 위치: root(src/web)가 아니라 레포 루트 */
const ENV_DIR = resolve('.');
const CLIENT_ENV_PREFIX = 'VITE_';
/** 데스크탑 dev 서버(5173)와 겹치지 않는 웹 dev·preview 포트 */
const WEB_PORT = 5183;

// 데스크탑과 같은 로컬 인증서로 HTTPS를 띄운다. 없으면 `npm run cert`로 발급한다.
const readHttpsOptions = () => {
  if (!existsSync(CERT_KEY_PATH) || !existsSync(CERT_PATH)) {
    return undefined;
  }

  return { key: readFileSync(CERT_KEY_PATH), cert: readFileSync(CERT_PATH) };
};

/**
 * 웹 빌드의 index.html에 웹용 CSP meta 태그를 넣는다. cloudOrigin(검증된 Supabase origin)이 있으면 connect-src에 더한다.
 * dev 서버에는 넣지 않는다(HMR 인라인 스크립트·소켓)
 */
const injectWebCsp = (cloudOrigin: string | undefined): Plugin => ({
  name: 'ridgeline-web-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: buildWebContentSecurityPolicy(cloudOrigin) },
      injectTo: 'head-prepend',
    },
  ],
});

const CERT_MISSING_WARNING =
  '[RIDGELINE] .cert/ 인증서가 없어 웹 dev·preview 서버를 HTTP로 띄웁니다. `npm run cert`로 로컬 인증서를 발급하면 HTTPS로 뜹니다.';

export default defineConfig(({ command, mode }) => {
  const https = readHttpsOptions();
  const env = loadEnv(mode, ENV_DIR, CLIENT_ENV_PREFIX);

  // 비밀 키는 VITE_* 정적 치환으로 번들에 남으므로 build·serve 모두 시작하지 않는다 (메시지에 키 값 없음)
  assertClientSafeCloudEnv(env);

  // 설정이 없거나 잘못되면 undefined — CSP에 아무것도 더하지 않는다
  const cloudOrigin = resolveCloudOrigin(env);

  // build에는 서버가 없으므로 dev·preview(serve)에서만 알린다
  if (command === 'serve' && !https) {
    console.warn(CERT_MISSING_WARNING);
  }

  return {
    root: resolve('src/web'),
    envDir: ENV_DIR,
    envPrefix: CLIENT_ENV_PREFIX,
    base: './',
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        '@renderer': resolve('src/renderer'),
        '@web': resolve('src/web'),
      },
    },
    plugins: [react(), injectWebCsp(cloudOrigin), createTrailTilesPlugin()],
    server: { https, port: WEB_PORT, strictPort: true },
    preview: { https, port: WEB_PORT, strictPort: true },
    build: {
      outDir: resolve('dist-web'),
      emptyOutDir: true,
      // MapLibre·three.js를 포함한 렌더러 청크가 크다 (정적 호스팅·데스크탑과 같은 단일 청크)
      chunkSizeWarningLimit: 3_000,
    },
  };
});
