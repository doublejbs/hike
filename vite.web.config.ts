import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig, loadEnv } from 'vite';
import { createTrailTilesPlugin } from './scripts/trail-tiles/TrailTilesVitePlugin';
import { assertClientSafeCloudEnv } from './src/shared/cloud/CloudBuildGuard';
import { resolveCloudOrigin } from './src/shared/cloud/CloudEnvOrigin';
import { buildWebContentSecurityPolicy } from './src/shared/security/ContentSecurityPolicy';
import { insertAfterCharsetMeta, insertBeforeHeadClose, renderHtmlTags } from './src/shared/web/HtmlHead';
import { HtmlTagName } from './src/shared/web/HtmlTagName';
import { buildOpenGraphTags, toSitePagePath } from './src/shared/web/OpenGraphTags';
import { resolvePublicSiteBase } from './src/shared/validation/PublicSiteUrl';
import { resolveDevRedirectPath } from './src/shared/web/DevRedirectPath';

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
 * 웹 빌드의 HTML(앱·소개 페이지 모두)에 웹용 CSP meta 태그를 `<meta charset>` 바로 뒤에 넣는다(charset 선언을 문서 앞쪽에 둔다).
 * cloudOrigin(검증된 Supabase origin)이 있으면 connect-src에 더한다.
 * dev 서버에는 넣지 않는다(HMR 인라인 스크립트·소켓)
 */
const injectWebCsp = (cloudOrigin: string | undefined): Plugin => ({
  name: 'ridgeline-web-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    insertAfterCharsetMeta(
      html,
      renderHtmlTags([
        {
          tag: HtmlTagName.META,
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: buildWebContentSecurityPolicy(cloudOrigin),
          },
        },
      ]),
    ),
});

/**
 * 웹 HTML(앱 `index.html`·소개 `about/index.html` — F21) head 끝에 공유 미리보기 태그(F20)를 넣는다. build·serve 모두.
 * 페이지 경로에 맞춰 canonical·og:url과 아이콘 상대 주소를 정한다
 */
const injectOpenGraphTags = (siteUrl: string | undefined): Plugin => ({
  name: 'ridgeline-web-open-graph',
  transformIndexHtml: (html, context) =>
    insertBeforeHeadClose(html, renderHtmlTags(buildOpenGraphTags(siteUrl, toSitePagePath(context.path)).tags)),
});

const HTTP_FOUND = 302;

/** 미들웨어가 쓰는 응답 부분 (node:http ServerResponse) */
interface ServerResponseLike {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

/**
 * dev·preview 서버: 잠깐 앱을 두었던 `/app`·`/app/…`을 쿼리를 유지한 채 루트로, `/about`을 `/about/`으로 넘긴다
 * (배포는 vercel.json `redirects`·`trailingSlash` — F21)
 */
const redirectLegacyPaths = (): Plugin => {
  const middleware = (request: { url?: string }, response: ServerResponseLike, next: () => void): void => {
    const location = request.url === undefined ? null : resolveDevRedirectPath(request.url);

    if (location === null) {
      next();

      return;
    }

    response.statusCode = HTTP_FOUND;
    response.setHeader('Location', location);
    response.end();
  };

  return {
    name: 'ridgeline-web-legacy-paths',
    configureServer: (server) => {
      server.middlewares.use(middleware);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(middleware);
    },
  };
};

const OPEN_GRAPH_URL_WARNING =
  '[RIDGELINE] VITE_PUBLIC_SITE_URL이 없거나 올바른 https 주소가 아니어서 공유 미리보기의 절대 주소 태그(og:url·og:image·canonical 등)를 넣지 않았습니다.';

const CERT_MISSING_WARNING =
  '[RIDGELINE] .cert/ 인증서가 없어 웹 dev·preview 서버를 HTTP로 띄웁니다. `npm run cert`로 로컬 인증서를 발급하면 HTTPS로 뜹니다.';

export default defineConfig(({ command, mode }) => {
  const https = readHttpsOptions();
  const env = loadEnv(mode, ENV_DIR, CLIENT_ENV_PREFIX);

  // 비밀 키는 VITE_* 정적 치환으로 번들에 남으므로 build·serve 모두 시작하지 않는다 (메시지에 키 값 없음)
  assertClientSafeCloudEnv(env);

  // 설정이 없거나 잘못되면 undefined — CSP에 아무것도 더하지 않는다
  const cloudOrigin = resolveCloudOrigin(env);

  // 기준 주소가 없거나 잘못되면 절대 주소 태그만 빼고 빌드는 계속한다 (값은 출력하지 않는다)
  if (command === 'build' && resolvePublicSiteBase(env.VITE_PUBLIC_SITE_URL) === null) {
    console.warn(OPEN_GRAPH_URL_WARNING);
  }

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
    plugins: [
      react(),
      injectWebCsp(cloudOrigin),
      injectOpenGraphTags(env.VITE_PUBLIC_SITE_URL),
      createTrailTilesPlugin(),
      redirectLegacyPaths(),
    ],
    server: { https, port: WEB_PORT, strictPort: true },
    preview: { https, port: WEB_PORT, strictPort: true },
    build: {
      outDir: resolve('dist-web'),
      emptyOutDir: true,
      // 멀티 페이지 (F21): 사이트 루트는 앱, 소개 페이지는 /about/ (React·지도 번들 없음)
      rolldownOptions: {
        input: {
          app: resolve('src/web/index.html'),
          about: resolve('src/web/about/index.html'),
        },
      },
      // MapLibre·three.js를 포함한 렌더러 청크가 크다 (정적 호스팅·데스크탑과 같은 단일 청크)
      chunkSizeWarningLimit: 3_000,
    },
  };
});
