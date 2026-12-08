import { BILLING_RETURN_PARAMS } from '@shared/billing/BillingCallback';
import { SUBSCRIBE_PARAM } from '@shared/billing/SubscribeIntent';
import { OAUTH_RETURN_PARAMS } from '@shared/cloud/OAuthCallback';
import { WEB_APP_SEGMENT } from '@shared/web/WebAppPath';

/**
 * 앱이 사이트 루트(`/`)에 있던 때의 주소로 들어오는 앱용 쿼리 (F21 이전 주소 호환).
 * 구독 화면(subscribe), 토스 결제 복귀(BillingCallback), 웹 OAuth 복귀(OAuthCallback)가 읽는 키를 원본 모듈에서 모은다.
 * vercel.json의 서버 쪽 redirects도 같은 키를 쓴다 (tests/LandingPage.test.ts가 맞춰 본다)
 */
export const LEGACY_APP_QUERY_KEYS: readonly string[] = [
  ...new Set([SUBSCRIBE_PARAM, ...BILLING_RETURN_PARAMS, ...OAUTH_RETURN_PARAMS]),
];

/** 소개 페이지 기준 앱 경로 */
const APP_RELATIVE_PATH = `./${WEB_APP_SEGMENT}/`;
const HASH_PREFIX = '#';

const parseUrl = (href: string): URL | null => {
  try {
    return new URL(href);
  } catch {
    return null;
  }
};

/** 해시(`#a=1&b=2`)를 쿼리처럼 읽는다 — 공급자가 오류를 해시에 붙여 돌려보내는 경우 */
const readHashParams = (hash: string): URLSearchParams =>
  new URLSearchParams(hash.startsWith(HASH_PREFIX) ? hash.slice(HASH_PREFIX.length) : hash);

const hasLegacyKey = (params: URLSearchParams): boolean => LEGACY_APP_QUERY_KEYS.some((key) => params.has(key));

/** 경로에 이미 `app` 디렉터리가 있는지 (앱 페이지에서 다시 넘기지 않게 — 넘기기 반복 방지) */
const isInsideAppPath = (pathname: string): boolean => pathname.split('/').slice(0, -1).includes(WEB_APP_SEGMENT);

/**
 * 소개 페이지 주소에 앱용 쿼리(또는 해시)가 있으면 같은 쿼리·해시를 유지한 앱 주소(`<소개 페이지 디렉터리>/app/?…`)를,
 * 없으면(쿼리 없음·무관한 쿼리) null을 돌려준다. 이미 `app/` 아래 경로이거나 주소가 URL이 아니어도 null
 */
export const resolveLegacyAppRedirect = (href: string): string | null => {
  const url = parseUrl(href);

  if (url === null || isInsideAppPath(url.pathname)) {
    return null;
  }

  if (!hasLegacyKey(url.searchParams) && !hasLegacyKey(readHashParams(url.hash))) {
    return null;
  }

  const target = new URL(APP_RELATIVE_PATH, url);

  target.search = url.search;
  target.hash = url.hash;

  return target.href;
};
