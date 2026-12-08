import { SUBSCRIBE_PARAM, SUBSCRIBE_PARAM_VALUE } from '../billing/SubscribeIntent';
import { validateHttpsUrl } from './InputValidator';

/** 웹 빌드 루트(dist-web/)에 복사되는 개인정보처리방침 파일 (src/web/public/Privacy.html) */
export const PRIVACY_POLICY_FILE_NAME = 'Privacy.html';
/** 웹 빌드 루트(dist-web/)에 복사되는 이용약관 파일 (src/web/public/Terms.html) */
export const TERMS_FILE_NAME = 'Terms.html';
/** 웹 빌드 루트(dist-web/) 아래 국내 등산로 타일 경로 (F17) */
export const TRAIL_TILE_PATH = 'trail-tiles/v1/';

/** 검증기(https만, 2048자 이하, 사용자 정보 없음)를 통과하면 그 URL, 아니면 null */
const toSafeHttpsUrl = (value: string): string | null => {
  try {
    return validateHttpsUrl(value);
  } catch {
    return null;
  }
};

/**
 * 배포된 웹 주소(데스크탑의 VITE_PUBLIC_SITE_URL)의 기준 경로(`origin + 경로/`).
 * https만, 사용자 정보·쿼리·해시가 없어야 한다. 비었거나 잘못된 값이면 null.
 */
export const resolvePublicSiteBase = (siteUrl: unknown): string | null => {
  if (typeof siteUrl !== 'string') {
    return null;
  }

  const text = siteUrl.trim();

  if (text === '') {
    return null;
  }

  let url: URL;

  try {
    url = new URL(text);
  } catch {
    return null;
  }

  if (
    url.protocol !== 'https:' ||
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

/** 공개 웹 주소 아래 파일 주소. 경로가 있으면 그 아래 파일로 본다 */
const buildPublicSiteFileUrl = (siteUrl: unknown, fileName: string): string | null => {
  const base = resolvePublicSiteBase(siteUrl);

  return base === null ? null : toSafeHttpsUrl(`${base}${fileName}`);
};

/**
 * 웹: 현재 페이지 주소 기준 `./<파일>`의 절대 주소 (쿼리·해시 무시). 앱은 사이트 루트(`<사이트>/`)에 있으므로
 * 공개 파일(처리방침·약관·타일)과 같은 디렉터리다 (F21). 페이지 주소가 URL이 아니면 null
 */
const resolvePageFileUrl = (pageUrl: string, fileName: string): string | null => {
  try {
    return new URL(`./${fileName}`, pageUrl).href;
  } catch {
    return null;
  }
};

/**
 * 배포된 웹 주소(데스크탑의 VITE_PUBLIC_SITE_URL)에서 개인정보처리방침 주소를 만든다.
 * https만, 사용자 정보·쿼리·해시가 없어야 하며, 경로가 있으면 그 아래 파일로 본다. 비었거나 잘못된 값이면 null.
 */
export const buildPrivacyPolicyUrl = (siteUrl: unknown): string | null =>
  buildPublicSiteFileUrl(siteUrl, PRIVACY_POLICY_FILE_NAME);

/** 웹: 현재 페이지 주소 기준 `./Privacy.html`의 절대 주소 (쿼리·해시 무시). 페이지 주소가 URL이 아니면 null */
export const resolvePagePrivacyPolicyUrl = (pageUrl: string): string | null =>
  resolvePageFileUrl(pageUrl, PRIVACY_POLICY_FILE_NAME);

/** 데스크탑: 배포된 웹 주소에서 이용약관 주소(`<값>/Terms.html`)를 만든다. 규칙은 buildPrivacyPolicyUrl과 같다 */
export const buildTermsUrl = (siteUrl: unknown): string | null =>
  buildPublicSiteFileUrl(siteUrl, TERMS_FILE_NAME);

/** 웹: 현재 페이지 주소 기준 `./Terms.html`의 절대 주소. 페이지 주소가 URL이 아니면 null */
export const resolvePageTermsUrl = (pageUrl: string): string | null =>
  resolvePageFileUrl(pageUrl, TERMS_FILE_NAME);

/**
 * 데스크탑 "구독하기": 배포된 웹 앱의 구독 화면(`<값>/?subscribe=1` — 앱은 사이트 루트, F21). 규칙은 buildPrivacyPolicyUrl과 같다.
 * 비었거나 잘못된 값이면 null (구독 버튼 대신 안내 문구).
 */
export const buildSubscribePageUrl = (siteUrl: unknown): string | null => {
  const base = resolvePublicSiteBase(siteUrl);

  return base === null ? null : toSafeHttpsUrl(`${base}?${SUBSCRIBE_PARAM}=${SUBSCRIBE_PARAM_VALUE}`);
};

/**
 * 데스크탑: 배포된 웹 주소에서 국내 등산로 타일 기준 주소(`<값>/trail-tiles/v1/`)를 만든다 (F17).
 * 규칙은 buildPrivacyPolicyUrl과 같다. 비었거나 잘못된 값이면 null (Overpass만 쓴다).
 */
export const buildTrailTileBaseUrl = (siteUrl: unknown): string | null =>
  buildPublicSiteFileUrl(siteUrl, TRAIL_TILE_PATH);

/** 웹: 현재 페이지 주소 기준 `./trail-tiles/v1/`의 절대 주소 (쿼리·해시 무시). 페이지 주소가 URL이 아니면 null */
export const resolvePageTrailTileBaseUrl = (pageUrl: string): string | null =>
  resolvePageFileUrl(pageUrl, TRAIL_TILE_PATH);
