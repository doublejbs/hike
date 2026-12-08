import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { CURATED_MOUNTAINS } from '@shared/data/CuratedMountains';
import kfsCatalog from '@shared/data/KfsMountainCatalog.json';
import { buildOpenGraphTags, toSitePagePath } from '@shared/web/OpenGraphTags';
import {
  buildSubscribePageUrl,
  buildWebAppUrl,
  resolvePagePrivacyPolicyUrl,
  resolvePageTermsUrl,
  resolvePageTrailTileBaseUrl,
} from '@shared/validation/PublicSiteUrl';
import {
  HERO_MAX_DIM_OPACITY,
  HERO_MAX_SCALE,
  NAV_SOLID_SCROLL_Y,
  RESTING_HERO_EFFECT,
  computeHeroEffect,
  computeScrollProgress,
  isNavSolid,
} from '@web/landing/HeroMotion';
import { BILLING_RETURN_PARAMS } from '@shared/billing/BillingCallback';
import { SUBSCRIBE_PARAM } from '@shared/billing/SubscribeIntent';
import { OAUTH_RETURN_PARAMS } from '@shared/cloud/OAuthCallback';
import { resolveAppTrailingSlashPath } from '@shared/web/WebAppPath';
import { LEGACY_APP_QUERY_KEYS, resolveLegacyAppRedirect } from '@web/landing/LegacyAppRedirect';
import type { TossBillingAuthParams, TossPaymentsFactory } from '@web/TossBillingAdapter';
import { createTossBillingAdapter } from '@web/TossBillingAdapter';

const SITE = 'https://ridgeline.example.app';
/** 소개 페이지 JS·CSS 목표 (F21: gzip 전 50 KB) */
const LANDING_ASSET_BUDGET_BYTES = 50 * 1024;

/** 저장소 루트 기준 파일 */
const repoPath = (path: string): URL => new URL(`../${path}`, import.meta.url);
const readRepoFile = (path: string): string => readFileSync(repoPath(path), 'utf8');

describe('히어로 스크롤 효과 (F21)', () => {
  it.each([
    ['맨 위', 0, 800, 0],
    ['절반', 400, 800, 0.5],
    ['끝', 800, 800, 1],
    ['끝을 넘음', 2400, 800, 1],
    ['음수(고무줄 스크롤)', -60, 800, 0],
    ['거리 0', 100, 0, 0],
    ['음수 거리', 100, -10, 0],
    ['NaN', Number.NaN, 800, 0],
    ['무한대 거리', 100, Number.POSITIVE_INFINITY, 0],
  ])('진행률: %s', (_name, scrollY, distance, expected) => {
    expect(computeScrollProgress(scrollY, distance)).toBeCloseTo(expected, 10);
  });

  it('진행률 0이면 원래 크기·덮개 없음, 1이면 1.08배·최대 어두움', () => {
    expect(computeHeroEffect(0, false)).toEqual({ scale: 1, dimOpacity: 0 });

    const end = computeHeroEffect(1, false);

    expect(HERO_MAX_SCALE).toBe(1.08);
    expect(end.scale).toBeCloseTo(HERO_MAX_SCALE, 10);
    expect(end.dimOpacity).toBeCloseTo(HERO_MAX_DIM_OPACITY, 10);
  });

  it('중간 값은 선형으로 보간한다', () => {
    const half = computeHeroEffect(0.5, false);

    expect(half.scale).toBeCloseTo(1.04, 10);
    expect(half.dimOpacity).toBeCloseTo(HERO_MAX_DIM_OPACITY / 2, 10);
  });

  it('범위 밖 진행률은 잘라 쓴다', () => {
    expect(computeHeroEffect(-1, false)).toEqual(RESTING_HERO_EFFECT);
    expect(computeHeroEffect(5, false).scale).toBeCloseTo(HERO_MAX_SCALE, 10);
    expect(computeHeroEffect(Number.NaN, false)).toEqual(RESTING_HERO_EFFECT);
  });

  it('움직임 줄이기 설정이면 진행률과 관계없이 정지 상태', () => {
    for (const progress of [0, 0.3, 1]) {
      expect(computeHeroEffect(progress, true)).toEqual(RESTING_HERO_EFFECT);
    }
  });

  it('내비게이션 배경은 조금이라도 스크롤한 뒤에 깐다', () => {
    expect(isNavSolid(0)).toBe(false);
    expect(isNavSolid(NAV_SOLID_SCROLL_Y)).toBe(false);
    expect(isNavSolid(NAV_SOLID_SCROLL_Y + 1)).toBe(true);
    expect(isNavSolid(Number.NaN)).toBe(false);
  });
});

describe('이전 주소 호환: 루트로 오는 앱용 쿼리 (F21)', () => {
  it.each([
    ['구독 화면', `${SITE}/?subscribe=1`, `${SITE}/app/?subscribe=1`],
    [
      '결제 성공 복귀',
      `${SITE}/?billing=success&interval=MONTH&authKey=bln_x&customerKey=abc`,
      `${SITE}/app/?billing=success&interval=MONTH&authKey=bln_x&customerKey=abc`,
    ],
    [
      '결제 실패 복귀',
      `${SITE}/?billing=fail&code=PAY_PROCESS_CANCELED&message=%EC%B7%A8%EC%86%8C`,
      `${SITE}/app/?billing=fail&code=PAY_PROCESS_CANCELED&message=%EC%B7%A8%EC%86%8C`,
    ],
    ['OAuth 코드', `${SITE}/?code=abc123`, `${SITE}/app/?code=abc123`],
    [
      'OAuth 오류',
      `${SITE}/?error=access_denied&error_description=denied`,
      `${SITE}/app/?error=access_denied&error_description=denied`,
    ],
    [
      '해시의 OAuth 오류',
      `${SITE}/#error=server_error&error_code=500`,
      `${SITE}/app/#error=server_error&error_code=500`,
    ],
    ['index.html로 온 경우', `${SITE}/index.html?subscribe=1`, `${SITE}/app/?subscribe=1`],
    ['하위 경로 배포', 'https://example.app/ridgeline/?code=x', 'https://example.app/ridgeline/app/?code=x'],
    ['다른 쿼리·해시도 유지', `${SITE}/?utm_source=a&code=x#top`, `${SITE}/app/?utm_source=a&code=x#top`],
  ])('%s → /app/ (쿼리 유지)', (_name, href, expected) => {
    expect(resolveLegacyAppRedirect(href)).toBe(expected);
  });

  it.each([
    ['쿼리 없음', `${SITE}/`],
    ['무관한 쿼리', `${SITE}/?utm_source=kakao&ref=share`],
    ['섹션 해시', `${SITE}/#terrain`],
    ['URL 아님', 'not a url'],
  ])('%s → 넘기지 않는다', (_name, href) => {
    expect(resolveLegacyAppRedirect(href)).toBeNull();
  });

  it('앱이 읽는 쿼리 키(구독·결제 복귀·OAuth 복귀 원본 상수)를 모두 포함한다', () => {
    const sourceKeys = [SUBSCRIBE_PARAM, ...BILLING_RETURN_PARAMS, ...OAUTH_RETURN_PARAMS];

    expect(new Set(LEGACY_APP_QUERY_KEYS)).toEqual(new Set(sourceKeys));
    expect(LEGACY_APP_QUERY_KEYS).toEqual(
      expect.arrayContaining(['subscribe', 'billing', 'authKey', 'code', 'error']),
    );
  });

  it.each([
    ['앱 페이지', `${SITE}/app/?code=x`],
    ['앱 index.html', `${SITE}/app/index.html?subscribe=1`],
    ['하위 경로 앱 페이지', 'https://example.app/ridgeline/app/?billing=success'],
  ])('이미 앱 경로(%s)면 다시 넘기지 않는다 (반복 방지)', (_name, href) => {
    expect(resolveLegacyAppRedirect(href)).toBeNull();
  });

  it('끝 슬래시 없는 /app 은 소개 페이지 판정에서 /app/ 으로 넘긴다', () => {
    expect(resolveLegacyAppRedirect(`${SITE}/app?code=x`)).toBe(`${SITE}/app/?code=x`);
  });
});

describe('dev 서버의 /app → /app/ (F21)', () => {
  it.each([
    ['/app', '/app/'],
    ['/app?subscribe=1', '/app/?subscribe=1'],
  ])('%s → %s', (requestUrl, expected) => {
    expect(resolveAppTrailingSlashPath(requestUrl)).toBe(expected);
  });

  it.each(['/', '/app/', '/app/index.html', '/apple', '/landing/Landing.ts'])(
    '%s 는 그대로',
    (requestUrl) => {
      expect(resolveAppTrailingSlashPath(requestUrl)).toBeNull();
    },
  );
});

describe('앱이 /app/으로 옮긴 뒤의 주소 (F21)', () => {
  it('데스크탑 구독 화면은 <사이트>/app/?subscribe=1', () => {
    expect(buildWebAppUrl(SITE)).toBe(`${SITE}/app/`);
    expect(buildSubscribePageUrl(SITE)).toBe(`${SITE}/app/?subscribe=1`);
    expect(buildSubscribePageUrl('https://example.app/ridgeline')).toBe(
      'https://example.app/ridgeline/app/?subscribe=1',
    );
    expect(buildSubscribePageUrl('http://insecure.example')).toBeNull();
  });

  it('웹 앱(/app/)의 처리방침·약관·등산로 타일은 사이트 루트 파일을 가리킨다', () => {
    const pageUrl = `${SITE}/app/?billing=success#x`;

    expect(resolvePagePrivacyPolicyUrl(pageUrl)).toBe(`${SITE}/Privacy.html`);
    expect(resolvePageTermsUrl(pageUrl)).toBe(`${SITE}/Terms.html`);
    expect(resolvePageTrailTileBaseUrl(pageUrl)).toBe(`${SITE}/trail-tiles/v1/`);
  });

  it('토스 결제 성공·실패 복귀 주소는 앱 페이지(/app/)로 돌아온다', async () => {
    const requests: TossBillingAuthParams[] = [];
    const factory: TossPaymentsFactory = () => ({
      payment: () => ({
        requestBillingAuth: async (params) => {
          requests.push(params);
        },
      }),
    });
    const adapter = createTossBillingAdapter({
      clientKey: 'test_ck_D5GePWvyJnrK0W0k6q8gLzN97Eoq',
      getLocation: () => ({ origin: SITE, pathname: '/app/' }),
      loadSdk: async () => factory,
    });

    await adapter.requestBillingAuth({
      customerKey: '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10',
      interval: PlanInterval.MONTH,
      customerEmail: null,
      customerName: null,
    });

    expect(requests[0]?.successUrl).toBe(`${SITE}/app/?billing=success&interval=MONTH`);
    expect(requests[0]?.failUrl).toBe(`${SITE}/app/?billing=fail&interval=MONTH`);
  });
});

describe('페이지별 공유 미리보기 태그 (F20·F21)', () => {
  it.each([
    ['/index.html', ''],
    ['/app/index.html', 'app/'],
    ['/app/', 'app/'],
    ['index.html', ''],
  ])('HTML 경로 %s → 페이지 경로 "%s"', (htmlPath, expected) => {
    expect(toSitePagePath(htmlPath)).toBe(expected);
  });

  it('앱 페이지: canonical·og:url은 /app/, 아이콘은 사이트 루트 파일, 이미지는 같다', () => {
    const { tags } = buildOpenGraphTags(`${SITE}/`, 'app/');
    const canonical = tags.find((tag) => tag.attrs.rel === 'canonical');
    const ogUrl = tags.find((tag) => tag.attrs.property === 'og:url');
    const ogImage = tags.find((tag) => tag.attrs.property === 'og:image');
    const icon = tags.find((tag) => tag.attrs.rel === 'icon');

    expect(canonical?.attrs.href).toBe(`${SITE}/app/`);
    expect(ogUrl?.attrs.content).toBe(`${SITE}/app/`);
    expect(ogImage?.attrs.content).toBe(`${SITE}/OgImage.png`);
    expect(icon?.attrs.href).toBe('../Icon-32.png');
  });

  it('소개 페이지: 사이트 루트 기준 (기존과 같다)', () => {
    const { tags } = buildOpenGraphTags(`${SITE}/`);

    expect(tags.find((tag) => tag.attrs.rel === 'canonical')?.attrs.href).toBe(`${SITE}/`);
    expect(tags.find((tag) => tag.attrs.rel === 'icon')?.attrs.href).toBe('./Icon-32.png');
  });
});

describe('소개 페이지 HTML (src/web/index.html)', () => {
  const html = readRepoFile('src/web/index.html');

  it('산 수치는 묶은 산 목록(큐레이션 + 산림청)의 실제 개수다', () => {
    const count = CURATED_MOUNTAINS.length + kfsCatalog.mountains.length;

    expect(html).toContain(`${count.toLocaleString('en-US')}<span class="unit">개</span>`);
  });

  it('React·앱 진입점을 싣지 않고 소개 스크립트 하나만 쓴다', () => {
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];

    expect(scripts).toEqual(['<script type="module" src="./landing/Landing.ts">']);
    expect(html).not.toContain('WebRenderer');
  });

  it('기상·일조는 캡처 대신 글자·수치 패널이다 (Plus 전용 화면 — Weather.webp 없음)', () => {
    expect(html).not.toContain('Weather.webp');
    expect(html).toContain('class="daylight"');
    expect(html).toContain('기온·체감·풍속·강수확률·운량');
    expect(html).toMatch(/30<span class="unit">분<\/span>/);
  });

  it('h1은 하나', () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
  });

  it('모든 이미지에 alt·width·height가 있고, 히어로 외에는 지연 로딩한다', () => {
    const images = html.match(/<img\b[^>]*>/g) ?? [];

    expect(images.length).toBe(5);
    expect(html).toMatch(/Flythrough\.webp"\s+width="2560"\s+height="1440"/);

    for (const image of images) {
      expect(image).toMatch(/\salt="[^"]+"/);
      expect(image).toMatch(/\swidth="\d+"/);
      expect(image).toMatch(/\sheight="\d+"/);

      if (!image.includes('data-hero-image')) {
        expect(image).toContain('loading="lazy"');
      }
    }
  });

  it('인라인 스크립트·이벤트 핸들러 속성이 없다 (CSP)', () => {
    expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\son[a-z]+=/);
  });

  it('앱 진입 링크는 ./app/, 약관 링크는 사이트 루트 파일', () => {
    expect(html).toContain('href="./app/"');
    expect(html).toContain('href="./Privacy.html"');
    expect(html).toContain('href="./Terms.html"');
  });
});

describe('앱 페이지 HTML (src/web/app/index.html)', () => {
  it('앱 진입점을 한 단계 위에서 불러온다', () => {
    expect(readRepoFile('src/web/app/index.html')).toContain('src="../WebRenderer.tsx"');
  });
});

// `npm run build:web` 뒤에만 검사한다 (빌드 산출물이 없으면 건너뛴다)
const hasWebBuild = existsSync(repoPath('dist-web/app/index.html'));

describe.skipIf(!hasWebBuild)('웹 빌드 산출물 (dist-web)', () => {
  it.each(['dist-web/index.html', 'dist-web/app/index.html'])('%s 에 CSP·OG 태그가 들어간다', (path) => {
    const html = readRepoFile(path);

    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('rel="icon"');
  });

  it('소개 페이지는 Renderer·AppShellView 스크립트·modulepreload를 싣지 않는다', () => {
    const html = readRepoFile('dist-web/index.html');
    const references = html.match(/<(script|link)\b[^>]*>/g) ?? [];

    for (const reference of references) {
      expect(reference).not.toMatch(/Renderer|AppShellView|app-[\w-]+\.js/);
    }
  });

  it('소개 페이지가 싣는 JS·CSS는 합쳐 50 KB 이하 (gzip 전)', () => {
    const html = readRepoFile('dist-web/index.html');
    const assetPaths = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map(
      (match) => match[1],
    );
    const totalBytes = assetPaths.reduce((sum, path) => sum + statSync(repoPath(`dist-web/${path}`)).size, 0);

    expect(assetPaths.length).toBeGreaterThan(0);
    expect(totalBytes).toBeLessThanOrEqual(LANDING_ASSET_BUDGET_BYTES);
  });

  it('소개 페이지는 React·지도 번들을 싣지 않는다', () => {
    const html = readRepoFile('dist-web/index.html');
    const appHtml = readRepoFile('dist-web/app/index.html');
    const appScripts = appHtml.match(/src="[^"]+\.js"/g) ?? [];

    expect(appScripts.length).toBeGreaterThan(0);

    for (const script of appScripts) {
      expect(html).not.toContain(script.replace('../', './'));
    }
  });
});

interface VercelRedirect {
  source: string;
  destination: string;
  permanent?: boolean;
  has?: Array<{ type: string; key: string; value?: string }>;
}

describe('vercel.json redirects (F21)', () => {
  const config = JSON.parse(readRepoFile('src/web/public/vercel.json')) as {
    redirects?: VercelRedirect[];
    trailingSlash?: boolean;
  };
  const redirects = config.redirects ?? [];

  it('/app → /app/ (trailingSlash, redirect 규칙 없음)', () => {
    // `/app` → `/app/`은 redirect 규칙 대신 trailingSlash로 처리한다 (경로 규칙이 `/app/`까지 맞아 반복 리디렉트되지 않게)
    expect(config.trailingSlash).toBe(true);
    expect(redirects.some((rule) => rule.source === '/app')).toBe(false);
  });

  it('앱용 쿼리 키마다 / → /app/ 임시 넘기기가 하나씩 있다 (쿼리는 Vercel이 유지)', () => {
    const legacyRules = redirects.filter((rule) => rule.source === '/');

    expect(legacyRules.map((rule) => rule.has?.[0]?.key).sort()).toEqual([...LEGACY_APP_QUERY_KEYS].sort());

    for (const rule of legacyRules) {
      expect(rule.destination).toBe('/app/');
      expect(rule.permanent).toBe(false);
      expect(rule.has).toHaveLength(1);
      expect(rule.has?.[0]?.type).toBe('query');
      expect(rule.has?.[0]?.value).toBeUndefined();
    }
  });

  it('넘기는 곳에 쿼리를 새로 붙이지 않는다 (원래 쿼리를 덮지 않게)', () => {
    for (const rule of redirects) {
      expect(rule.destination).not.toContain('?');
    }
  });
});
