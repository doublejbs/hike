import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { CURATED_MOUNTAINS } from '@shared/data/CuratedMountains';
import kfsCatalog from '@shared/data/KfsMountainCatalog.json';
import { buildOpenGraphTags, toSitePagePath } from '@shared/web/OpenGraphTags';
import { resolveDevRedirectPath } from '@shared/web/DevRedirectPath';
import {
  buildSubscribePageUrl,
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
import type { PortOneIssueBillingKeyRequest } from '@web/PortOneBillingAdapter';
import { createPortOneBillingAdapter } from '@web/PortOneBillingAdapter';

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

/**
 * 이전 앱 주소(`/app…`)·끝 슬래시 없는 `/about`의 최종 목적지 (쿼리 유지).
 * 배포(vercel.json)와 dev·preview 서버(resolveDevRedirectPath)가 같은 곳에 닿아야 한다 (F21)
 */
const REDIRECT_CASES: Array<[string, string]> = [
  ['/app', '/'],
  ['/app/', '/'],
  ['/app?subscribe=1', '/?subscribe=1'],
  ['/app/?subscribe=1', '/?subscribe=1'],
  ['/app/?code=abc&state=s', '/?code=abc&state=s'],
  ['/app/?billing=return&interval=MONTH', '/?billing=return&interval=MONTH'],
  ['/app/index.html?billing=return', '/index.html?billing=return'],
  ['/app/Privacy.html', '/Privacy.html'],
  ['/app/x/y', '/x/y/'],
  ['/app/x/y/', '/x/y/'],
  ['/about', '/about/'],
  ['/about?ref=share', '/about/?ref=share'],
];

/** 넘기지 않는 경로 (배포·dev 공통) */
const UNREDIRECTED_PATHS = [
  '/',
  '/?code=x',
  '/index.html',
  '/about/',
  '/about/index.html',
  '/apple/',
  '/application/x/',
  '/APP/',
  '/assets/app-abc.js',
  '/landing/Hero.webp',
];

describe('dev·preview 서버의 이전 앱 주소 넘기기 (F21)', () => {
  it.each(REDIRECT_CASES)('%s → %s (배포와 같은 최종 목적지, 쿼리 유지)', (requestUrl, expected) => {
    expect(resolveDevRedirectPath(requestUrl)).toBe(expected);
  });

  it.each(UNREDIRECTED_PATHS)('%s 는 그대로', (requestUrl) => {
    expect(resolveDevRedirectPath(requestUrl)).toBeNull();
  });
});

describe('앱을 사이트 루트로 되돌린 뒤의 주소 (F21)', () => {
  it('데스크탑 구독 화면은 <사이트>/?subscribe=1', () => {
    expect(buildSubscribePageUrl(SITE)).toBe(`${SITE}/?subscribe=1`);
    expect(buildSubscribePageUrl('https://example.app/ridgeline')).toBe(
      'https://example.app/ridgeline/?subscribe=1',
    );
    expect(buildSubscribePageUrl('http://insecure.example')).toBeNull();
  });

  it('웹 앱(/)의 처리방침·약관·등산로 타일은 같은 디렉터리(사이트 루트) 파일을 가리킨다', () => {
    const pageUrl = `${SITE}/?billing=return#x`;

    expect(resolvePagePrivacyPolicyUrl(pageUrl)).toBe(`${SITE}/Privacy.html`);
    expect(resolvePageTermsUrl(pageUrl)).toBe(`${SITE}/Terms.html`);
    expect(resolvePageTrailTileBaseUrl(pageUrl)).toBe(`${SITE}/trail-tiles/v1/`);
  });

  it('포트원 빌링키 발급 복귀 주소는 앱 페이지(/)로 돌아온다', async () => {
    const requests: PortOneIssueBillingKeyRequest[] = [];
    const adapter = createPortOneBillingAdapter({
      storeId: 'store-11111111-2222-3333-4444-555555555555',
      channelKey: 'channel-key-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      getLocation: () => ({ origin: SITE, pathname: '/', assign: () => undefined }),
      loadSdk: async () => ({
        requestIssueBillingKey: async (request) => {
          requests.push(request);

          return { billingKey: 'fake_billing_key' };
        },
      }),
      createUuid: () => '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
    });

    await adapter.requestBillingAuth({
      customerKey: '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10',
      interval: PlanInterval.MONTH,
      customerEmail: null,
      customerName: null,
      customerPhone: null,
    });

    expect(requests[0]?.redirectUrl).toBe(
      `${SITE}/?billing=return&interval=MONTH&customerKey=7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10`,
    );
  });
});

describe('페이지별 공유 미리보기 태그 (F20·F21)', () => {
  it.each([
    ['/index.html', ''],
    ['/about/index.html', 'about/'],
    ['/about/', 'about/'],
    ['index.html', ''],
  ])('HTML 경로 %s → 페이지 경로 "%s"', (htmlPath, expected) => {
    expect(toSitePagePath(htmlPath)).toBe(expected);
  });

  it('소개 페이지: canonical·og:url은 /about/, 아이콘은 사이트 루트 파일, 이미지는 같다', () => {
    const { tags } = buildOpenGraphTags(`${SITE}/`, 'about/');
    const canonical = tags.find((tag) => tag.attrs.rel === 'canonical');
    const ogUrl = tags.find((tag) => tag.attrs.property === 'og:url');
    const ogImage = tags.find((tag) => tag.attrs.property === 'og:image');
    const icon = tags.find((tag) => tag.attrs.rel === 'icon');

    expect(canonical?.attrs.href).toBe(`${SITE}/about/`);
    expect(ogUrl?.attrs.content).toBe(`${SITE}/about/`);
    expect(ogImage?.attrs.content).toBe(`${SITE}/OgImage.png`);
    expect(icon?.attrs.href).toBe('../Icon-32.png');
  });

  it('앱 페이지: 사이트 루트 기준 (F21 이전과 같다)', () => {
    const { tags } = buildOpenGraphTags(`${SITE}/`);

    expect(tags.find((tag) => tag.attrs.rel === 'canonical')?.attrs.href).toBe(`${SITE}/`);
    expect(tags.find((tag) => tag.attrs.property === 'og:url')?.attrs.content).toBe(`${SITE}/`);
    expect(tags.find((tag) => tag.attrs.rel === 'icon')?.attrs.href).toBe('./Icon-32.png');
  });
});

describe('소개 페이지 HTML (src/web/about/index.html)', () => {
  const html = readRepoFile('src/web/about/index.html');

  it('산 수치는 묶은 산 목록(큐레이션 + 산림청)의 실제 개수다', () => {
    const count = CURATED_MOUNTAINS.length + kfsCatalog.mountains.length;

    expect(html).toContain(`${count.toLocaleString('en-US')}<span class="unit">개</span>`);
  });

  it('React·앱 진입점을 싣지 않고 소개 스크립트 하나만 쓴다 (한 단계 위 landing/)', () => {
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];

    expect(scripts).toEqual(['<script type="module" src="../landing/Landing.ts">']);
    expect(html).not.toContain('WebRenderer');
  });

  it('기상·일조는 캡처 대신 글자·수치 패널이다 (Plus 전용 화면 — Weather.webp 없음)', () => {
    expect(html).not.toContain('Weather.webp');
    expect(html).toContain('class="daylight"');
    expect(html).toContain('기온, 체감 온도, 풍속, 강수확률, 운량');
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
      // /about/에서도 풀리도록 사이트 루트 기준 절대 경로
      expect(image).toMatch(/\ssrc="\/landing\/[A-Za-z]+\.webp"/);

      if (!image.includes('data-hero-image')) {
        expect(image).toContain('loading="lazy"');
      }
    }
  });

  it('인라인 스크립트·이벤트 핸들러 속성이 없다 (CSP)', () => {
    expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\son[a-z]+=/);
  });

  it('앱 진입 링크는 한 단계 위(사이트 루트의 앱), 약관 링크는 사이트 루트 파일', () => {
    expect(html).toContain('href="../"');
    // 옛 앱 경로(app/)로 가는 사이트 안 링크가 없어야 한다 (App Store 주소의 /app/은 외부 링크라 제외)
    expect(html).not.toMatch(/href="(?:\.{0,2}\/)*app\//);
    expect(html).toContain('href="../Privacy.html"');
    expect(html).toContain('href="../Terms.html"');
  });
});

describe('앱 페이지 HTML (src/web/index.html)', () => {
  it('사이트 루트에서 앱 진입점을 불러온다', () => {
    expect(readRepoFile('src/web/index.html')).toContain('src="./WebRenderer.tsx"');
  });
});

// `npm run build:web` 뒤에만 검사한다 (빌드 산출물이 없거나 이전 구조면 건너뛴다)
const hasWebBuild = existsSync(repoPath('dist-web/about/index.html'));

describe.skipIf(!hasWebBuild)('웹 빌드 산출물 (dist-web)', () => {
  it.each([
    ['dist-web/index.html', `${SITE}/`],
    ['dist-web/about/index.html', `${SITE}/about/`],
  ])('%s 에 CSP·OG 태그가 들어간다', (path, canonical) => {
    const html = readRepoFile(path);

    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('rel="icon"');

    // 공개 사이트 주소가 설정된 빌드에서만 canonical이 들어간다 — 들어갔다면 페이지 경로를 가리킨다
    const canonicalHref = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];

    if (canonicalHref !== undefined) {
      expect(new URL(canonicalHref).pathname).toBe(new URL(canonical).pathname);
    }
  });

  it('앱 페이지(사이트 루트)는 React 앱 진입 스크립트를 싣는다', () => {
    const html = readRepoFile('dist-web/index.html');

    expect(html).toMatch(/<script type="module"[^>]*src="\.\/assets\/[^"]+\.js"/);
    expect(html).toContain('<div id="root">');
  });

  it('소개 페이지는 Renderer·AppShellView 스크립트·modulepreload를 싣지 않는다', () => {
    const html = readRepoFile('dist-web/about/index.html');
    const references = html.match(/<(script|link)\b[^>]*>/g) ?? [];

    for (const reference of references) {
      expect(reference).not.toMatch(/Renderer|AppShellView|app-[\w-]+\.js/);
    }
  });

  it('소개 페이지가 싣는 JS·CSS는 합쳐 50 KB 이하 (gzip 전)', () => {
    const html = readRepoFile('dist-web/about/index.html');
    const assetPaths = [...html.matchAll(/(?:src|href)="\.\.\/(assets\/[^"]+\.(?:js|css))"/g)].map(
      (match) => match[1],
    );
    const totalBytes = assetPaths.reduce((sum, path) => sum + statSync(repoPath(`dist-web/${path}`)).size, 0);

    expect(assetPaths.length).toBeGreaterThan(0);
    expect(totalBytes).toBeLessThanOrEqual(LANDING_ASSET_BUDGET_BYTES);
  });

  it('소개 페이지는 React·지도 번들을 싣지 않는다', () => {
    const html = readRepoFile('dist-web/about/index.html');
    const appHtml = readRepoFile('dist-web/index.html');
    const appScripts = appHtml.match(/src="[^"]+\.js"/g) ?? [];

    expect(appScripts.length).toBeGreaterThan(0);

    for (const script of appScripts) {
      expect(html).not.toContain(script.replace('./', '../'));
    }
  });

  it('소개 페이지 이미지는 사이트 루트의 landing/ 에 복사된다', () => {
    for (const name of ['Hero', 'Terrain', 'Route', 'Flythrough', 'Mobile']) {
      expect(existsSync(repoPath(`dist-web/landing/${name}.webp`))).toBe(true);
    }
  });
});

interface VercelHasCondition {
  type: string;
  value?: string;
}

interface VercelRedirect {
  source: string;
  destination: string;
  permanent?: boolean;
  has?: VercelHasCondition[];
}

/** 새 기본 주소의 host (F23) */
const NEW_SITE_HOST = 'trail-studio.vercel.app';
const NEW_SITE_ORIGIN = `https://${NEW_SITE_HOST}`;
/** 옛 기본 주소의 host — 새 주소로 308 넘긴다 (F23) */
const OLD_SITE_HOST = 'ridgeline-beige-chi.vercel.app';
/** vercel.json `has[].value`에 적는 옛 host — Vercel은 정규식으로 보므로 점을 이스케이프한다 */
const OLD_SITE_HOST_PATTERN = 'ridgeline-beige-chi\\.vercel\\.app';

/** 매개변수 이름과 사용자 정규식 `:name(regex)` 또는 기본 세그먼트 `:name` */
const PARAM_PATTERN = /:(\w+)(?:\(([^)]*)\))?/g;
const DEFAULT_SEGMENT = '[^\\/#\\?]+?';
/** 리디렉트를 따라가는 최대 횟수 (반복 감지) */
const MAX_REDIRECT_HOPS = 5;

/**
 * Vercel redirect source 해석 흉내 (path-to-regexp 6을 Vercel처럼 strict·sensitive로 — 끝 슬래시 선택 없음, 대소문자 구분).
 * 이 파일에서 쓰는 `:name(regex)`·`:name` 형태만 다룬다
 */
const compileVercelSource = (source: string): { regex: RegExp; names: string[] } => {
  const names: string[] = [];
  let pattern = '';
  let lastIndex = 0;

  for (const match of source.matchAll(PARAM_PATTERN)) {
    pattern += source.slice(lastIndex, match.index).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    pattern += `(${match[2] ?? DEFAULT_SEGMENT})`;
    names.push(match[1] ?? '');
    lastIndex = (match.index ?? 0) + match[0].length;
  }

  pattern += source.slice(lastIndex).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

  return { regex: new RegExp(`^${pattern}$`), names };
};

/**
 * Vercel `trailingSlash: true`의 경로 규칙 (redirects보다 먼저 적용된다).
 * 확장자 없는 마지막 세그먼트에 끝 슬래시를 붙이고, 확장자 있는 파일 경로의 끝 슬래시는 뗀다
 */
const applyTrailingSlash = (pathname: string): string | null => {
  if (/^\/(?:[^/]+\/)*[^/.]+$/.test(pathname)) {
    return `${pathname}/`;
  }

  if (/^\/(?:[^/]+\/)*[^/]+\.\w+\/$/.test(pathname)) {
    return pathname.slice(0, -1);
  }

  return null;
};

/** 요청 위치 (host + 경로) */
interface RequestLocation {
  host: string;
  pathname: string;
}

/**
 * `has` 조건이 모두 맞는지. 이 설정에서 쓰는 `host`만 다루고, 다른 종류는 시뮬레이션이 모르므로 실패시킨다.
 * Vercel처럼 `value`를 정규식으로 보고 host 전체에 맞춘다 (`^(?:value)$`)
 */
const matchesHasConditions = (rule: VercelRedirect, host: string): boolean =>
  (rule.has ?? []).every((condition) => {
    if (condition.type !== 'host') {
      throw new Error(`시뮬레이션이 모르는 has 조건: ${condition.type}`);
    }

    return new RegExp(`^(?:${condition.value ?? ''})$`).test(host);
  });

/** 목적지(상대 경로 또는 https 절대 주소)를 요청 위치로 바꾼다. 상대 경로면 같은 host다 */
const toRequestLocation = (destination: string, currentHost: string): RequestLocation => {
  if (destination.startsWith('/')) {
    return { host: currentHost, pathname: destination };
  }

  const url = new URL(destination);

  expect(url.protocol).toBe('https:');
  expect(url.search).toBe('');

  return { host: url.host, pathname: url.pathname };
};

/** 한 번의 요청에 대한 Vercel 리디렉트 목적지 (trailingSlash → redirects 순, has 조건 확인), 없으면 null */
const resolveVercelHop = (
  redirects: VercelRedirect[],
  location: RequestLocation,
  hasTrailingSlash: boolean,
): RequestLocation | null => {
  if (hasTrailingSlash) {
    const slashed = applyTrailingSlash(location.pathname);

    if (slashed !== null) {
      return { host: location.host, pathname: slashed };
    }
  }

  for (const rule of redirects) {
    const { regex, names } = compileVercelSource(rule.source);
    const match = regex.exec(location.pathname);

    if (match !== null && matchesHasConditions(rule, location.host)) {
      const destination = names.reduce(
        (result, name, index) => result.replace(`:${name}`, match[index + 1] ?? ''),
        rule.destination,
      );

      return toRequestLocation(destination, location.host);
    }
  }

  return null;
};

/**
 * 요청(경로 + 쿼리)이 거치는 리디렉트 목적지 목록. 쿼리는 Vercel이 유지한다.
 * 요청 host와 같은 host면 경로(`/x/?q`)로, 다른 host면 절대 주소(`https://host/x/?q`)로 적는다
 */
const followVercelRedirects = (
  config: { redirects?: VercelRedirect[]; trailingSlash?: boolean },
  requestUrl: string,
  requestHost: string = NEW_SITE_HOST,
): string[] => {
  const queryIndex = requestUrl.indexOf('?');
  const search = queryIndex === -1 ? '' : requestUrl.slice(queryIndex);
  let location: RequestLocation = {
    host: requestHost,
    pathname: queryIndex === -1 ? requestUrl : requestUrl.slice(0, queryIndex),
  };
  const hops: string[] = [];

  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
    const next = resolveVercelHop(config.redirects ?? [], location, config.trailingSlash === true);

    if (next === null) {
      return hops;
    }

    location = next;

    const prefix = location.host === requestHost ? '' : `https://${location.host}`;

    hops.push(`${prefix}${location.pathname}${search}`);
  }

  throw new Error(`리디렉트 반복: ${requestUrl} → ${hops.join(' → ')}`);
};

describe('vercel.json redirects (F21)', () => {
  const config = JSON.parse(readRepoFile('src/web/public/vercel.json')) as {
    redirects?: VercelRedirect[];
    trailingSlash?: boolean;
  };
  const redirects = config.redirects ?? [];

  it('trailingSlash를 유지한다 (/about → /about/)', () => {
    expect(config.trailingSlash).toBe(true);
  });

  it('host 조건 없는 규칙은 /app/… 하나뿐이고 영구(308)로 루트에 넘긴다 (쿼리 조건 규칙은 없다)', () => {
    expect(redirects.filter((rule) => rule.has === undefined)).toEqual([
      { source: '/app/:path(.*)', destination: '/:path', permanent: true },
    ]);
  });

  it('조건 규칙은 옛 host 조건뿐이고, 모두 새 주소로 영구(308) 넘긴다 (F23)', () => {
    const conditional = redirects.filter((rule) => rule.has !== undefined);

    expect(conditional.length).toBeGreaterThan(0);

    for (const rule of conditional) {
      expect(rule.has).toEqual([{ type: 'host', value: OLD_SITE_HOST_PATTERN }]);
      expect(rule.permanent).toBe(true);
      expect(rule.destination.startsWith(`${NEW_SITE_ORIGIN}/`)).toBe(true);
    }
  });

  it('옛 host 규칙이 host 조건 없는 /app 규칙보다 먼저 온다 (옛 주소의 /app/은 새 주소 /로 바로 간다)', () => {
    const lastConditional = redirects.findLastIndex((rule) => rule.has !== undefined);
    const firstPlain = redirects.findIndex((rule) => rule.has === undefined);

    expect(lastConditional).toBeLessThan(firstPlain);
  });

  it.each(REDIRECT_CASES)('%s → 최종 %s (쿼리 유지)', (requestUrl, expected) => {
    expect(followVercelRedirects(config, requestUrl).at(-1)).toBe(expected);
  });

  it.each([
    ['/app', ['/app/', '/']],
    ['/app?subscribe=1', ['/app/?subscribe=1', '/?subscribe=1']],
    ['/app/', ['/']],
    ['/app/x/y', ['/app/x/y/', '/x/y/']],
    ['/app/index.html', ['/index.html']],
  ])('%s 는 trailingSlash 다음 redirects 순서로 넘어간다', (requestUrl, expected) => {
    expect(followVercelRedirects(config, requestUrl)).toEqual(expected);
  });

  it.each(UNREDIRECTED_PATHS)('%s 는 넘기지 않는다', (requestUrl) => {
    expect(followVercelRedirects(config, requestUrl)).toEqual([]);
  });

  it.each([
    ['/', [`${NEW_SITE_ORIGIN}/`]],
    ['/?code=x', [`${NEW_SITE_ORIGIN}/?code=x`]],
    ['/?code=abc&state=s', [`${NEW_SITE_ORIGIN}/?code=abc&state=s`]],
    ['/?billing=return&interval=MONTH', [`${NEW_SITE_ORIGIN}/?billing=return&interval=MONTH`]],
    ['/index.html', [`${NEW_SITE_ORIGIN}/index.html`]],
    ['/about/', [`${NEW_SITE_ORIGIN}/about/`]],
    ['/about', ['/about/', `${NEW_SITE_ORIGIN}/about/`]],
    ['/about/index.html', [`${NEW_SITE_ORIGIN}/about/index.html`]],
    ['/Privacy.html', [`${NEW_SITE_ORIGIN}/Privacy.html`]],
    ['/assets/app-abc.js', [`${NEW_SITE_ORIGIN}/assets/app-abc.js`]],
    ['/app/', [`${NEW_SITE_ORIGIN}/`]],
    ['/app/?subscribe=1', [`${NEW_SITE_ORIGIN}/?subscribe=1`]],
    ['/app/?code=abc&state=s', [`${NEW_SITE_ORIGIN}/?code=abc&state=s`]],
    ['/app', ['/app/', `${NEW_SITE_ORIGIN}/`]],
    ['/app?subscribe=1', ['/app/?subscribe=1', `${NEW_SITE_ORIGIN}/?subscribe=1`]],
    ['/app/x/y/', [`${NEW_SITE_ORIGIN}/x/y/`]],
  ])('옛 host의 %s → 새 주소의 같은 경로·쿼리 (F23)', (requestUrl, expected) => {
    expect(followVercelRedirects(config, requestUrl, OLD_SITE_HOST)).toEqual(expected);
  });

  it.each(['/', '/?code=x', '/about/', '/index.html', '/Privacy.html'])(
    '새 host의 %s 는 넘기지 않는다 (F23)',
    (requestUrl) => {
      expect(followVercelRedirects(config, requestUrl, NEW_SITE_HOST)).toEqual([]);
    },
  );

  it.each([
    ['미리보기 배포 host', 'trail-studio-git-main-team.vercel.app'],
    ['옛 host와 접두사만 같은 host', 'ridgeline-beige-chi.vercel.app.evil.test'],
    ['옛 host 앞에 다른 이름이 붙은 host', 'evil-ridgeline-beige-chi.vercel.app'],
    ['점 자리에 다른 글자가 들어간 host', 'ridgeline-beige-chiXvercel.app'],
    ['점 자리에 다른 글자가 들어간 host (둘째 점)', 'ridgeline-beige-chi.vercelXapp'],
  ])('%s 는 옛 host 규칙에 걸리지 않는다', (_name, host) => {
    expect(followVercelRedirects(config, '/?code=x', host)).toEqual([]);
    expect(followVercelRedirects(config, '/app/?subscribe=1', host)).toEqual(['/?subscribe=1']);
  });

  it('넘기는 곳에 쿼리를 새로 붙이지 않는다 (원래 쿼리는 Vercel이 유지)', () => {
    for (const rule of redirects) {
      expect(rule.destination).not.toContain('?');
    }
  });
});
