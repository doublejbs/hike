/**
 * 계획 공유 링크 주소 (F31). 토큰은 URL 프래그먼트(`#share=<토큰>`)에 둔다 —
 * 프래그먼트는 서버로 보내지지 않아 서버 로그·리퍼러에 남지 않는다.
 */

/** 서버가 만드는 토큰 형식: 64자 소문자 hex (0005_PlanShares.sql 의 형식 검사와 같다) */
export const PLAN_SHARE_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
/** 프래그먼트 안 공유 토큰 키 */
export const PLAN_SHARE_HASH_KEY = 'share';

/** 주소의 프래그먼트에서 읽은 공유 링크 */
export interface PlanShareHash {
  /** 프래그먼트에 share= 가 있었는지 (형식과 관계없이 — 있으면 주소에서 지운다) */
  hasShare: boolean;
  /** 형식이 맞는 토큰. 없거나 형식이 틀리면 null */
  token: string | null;
}

const NO_SHARE: PlanShareHash = { hasShare: false, token: null };

/** 형식이 맞는 공유 토큰인지 */
export const isPlanShareToken = (value: unknown): value is string =>
  typeof value === 'string' && PLAN_SHARE_TOKEN_PATTERN.test(value);

const readHashParams = (hash: string): URLSearchParams =>
  new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

/** 프래그먼트(`#share=…` 또는 `share=…`)에서 공유 토큰을 읽는다. 형식이 틀린 토큰은 null */
export const parsePlanShareHash = (hash: string): PlanShareHash => {
  const params = readHashParams(hash);

  if (!params.has(PLAN_SHARE_HASH_KEY)) {
    return NO_SHARE;
  }

  const token = params.get(PLAN_SHARE_HASH_KEY);

  return { hasShare: true, token: isPlanShareToken(token) ? token : null };
};

/** 주소에서 공유 토큰을 지운 주소 (다른 프래그먼트 값은 남기고, 남는 것이 없으면 `#`까지 지운다). URL이 아니면 그대로 */
export const stripPlanShareHash = (url: string): string => {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  const params = readHashParams(parsed.hash);

  if (!params.has(PLAN_SHARE_HASH_KEY)) {
    return url;
  }

  params.delete(PLAN_SHARE_HASH_KEY);

  const rest = params.toString();

  parsed.hash = rest === '' ? '' : `#${rest}`;

  return parsed.href;
};

/**
 * 공유 링크의 기준 주소를 검증한다: http(s)만, 사용자 정보·쿼리·프래그먼트가 없어야 하고 경로는 `/`로 끝나게 맞춘다.
 * (데스크탑은 VITE_PUBLIC_SITE_URL을 resolvePublicSiteBase로 검증한 https 주소, 웹은 현재 페이지 기준 주소를 넘긴다)
 */
const normalizeShareBase = (baseUrl: string): string | null => {
  let url: URL;

  try {
    url = new URL(baseUrl);
  } catch {
    return null;
  }

  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    return null;
  }

  const basePath = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;

  return `${url.origin}${basePath}`;
};

/** 웹: 현재 페이지 주소 기준 앱 주소(`./` — 쿼리·프래그먼트 제외). 페이지 주소가 URL이 아니면 null */
export const resolvePagePlanShareBase = (pageUrl: string): string | null => {
  try {
    return normalizeShareBase(new URL('./', pageUrl).href);
  } catch {
    return null;
  }
};

/** 공유 주소 `<기준 주소>#share=<토큰>`. 기준 주소나 토큰 형식이 틀리면 null */
export const buildPlanShareUrl = (baseUrl: string | null, token: string): string | null => {
  if (baseUrl === null || !isPlanShareToken(token)) {
    return null;
  }

  const base = normalizeShareBase(baseUrl);

  return base === null ? null : `${base}#${PLAN_SHARE_HASH_KEY}=${token}`;
};
