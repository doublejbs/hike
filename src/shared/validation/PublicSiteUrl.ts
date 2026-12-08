import { SUBSCRIBE_PARAM, SUBSCRIBE_PARAM_VALUE } from '../billing/SubscribeIntent';
import { WEB_APP_SEGMENT } from '../web/WebAppPath';
import { validateHttpsUrl } from './InputValidator';

/** 웹 빌드 루트(dist-web/)에 복사되는 개인정보처리방침 파일 (src/web/public/Privacy.html) */
export const PRIVACY_POLICY_FILE_NAME = 'Privacy.html';
/** 웹 빌드 루트(dist-web/)에 복사되는 이용약관 파일 (src/web/public/Terms.html) */
export const TERMS_FILE_NAME = 'Terms.html';
/** 웹 빌드 루트(dist-web/) 아래 국내 등산로 타일 경로 (F17) */
export const TRAIL_TILE_PATH = 'trail-tiles/v1/';
/** 웹 앱 페이지 경로 (사이트 기준 주소 아래). 사이트 루트는 소개 페이지다 (F21) */
export const WEB_APP_PATH = `${WEB_APP_SEGMENT}/`;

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
 * 웹 앱 페이지(`<사이트>/app/`) 주소에서 사이트 기준 주소(`<사이트>/`)의 `<파일>` 절대 주소 (쿼리·해시 무시).
 * 공개 파일(처리방침·약관·타일)은 앱 한 단계 위 사이트 루트에 있다 (F21). 페이지 주소가 URL이 아니면 null
 */
const resolvePageFileUrl = (pageUrl: string, fileName: string): string | null => {
  try {
    const pageDirectory = new URL('./', pageUrl);

    return new URL(`../${fileName}`, pageDirectory).href;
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

/** 웹: 앱 페이지(`/app/`) 기준 사이트 루트의 `Privacy.html` 절대 주소 (쿼리·해시 무시). 페이지 주소가 URL이 아니면 null */
export const resolvePagePrivacyPolicyUrl = (pageUrl: string): string | null =>
  resolvePageFileUrl(pageUrl, PRIVACY_POLICY_FILE_NAME);

/** 데스크탑: 배포된 웹 주소에서 이용약관 주소(`<값>/Terms.html`)를 만든다. 규칙은 buildPrivacyPolicyUrl과 같다 */
export const buildTermsUrl = (siteUrl: unknown): string | null =>
  buildPublicSiteFileUrl(siteUrl, TERMS_FILE_NAME);

/** 웹: 앱 페이지(`/app/`) 기준 사이트 루트의 `Terms.html` 절대 주소. 페이지 주소가 URL이 아니면 null */
export const resolvePageTermsUrl = (pageUrl: string): string | null =>
  resolvePageFileUrl(pageUrl, TERMS_FILE_NAME);

/** 배포된 웹 주소(VITE_PUBLIC_SITE_URL)의 웹 앱 주소(`<값>/app/`). 규칙은 buildPrivacyPolicyUrl과 같다 (F21) */
export const buildWebAppUrl = (siteUrl: unknown): string | null => buildPublicSiteFileUrl(siteUrl, WEB_APP_PATH);

/**
 * 데스크탑 "구독하기": 배포된 웹 앱의 구독 화면(`<값>/app/?subscribe=1`). 규칙은 buildPrivacyPolicyUrl과 같다.
 * 사이트 루트는 소개 페이지이므로 앱 경로로 연다 (F21). 비었거나 잘못된 값이면 null (구독 버튼 대신 안내 문구).
 */
export const buildSubscribePageUrl = (siteUrl: unknown): string | null => {
  const appUrl = buildWebAppUrl(siteUrl);

  return appUrl === null ? null : toSafeHttpsUrl(`${appUrl}?${SUBSCRIBE_PARAM}=${SUBSCRIBE_PARAM_VALUE}`);
};

/**
 * 데스크탑: 배포된 웹 주소에서 국내 등산로 타일 기준 주소(`<값>/trail-tiles/v1/`)를 만든다 (F17).
 * 규칙은 buildPrivacyPolicyUrl과 같다. 비었거나 잘못된 값이면 null (Overpass만 쓴다).
 */
export const buildTrailTileBaseUrl = (siteUrl: unknown): string | null =>
  buildPublicSiteFileUrl(siteUrl, TRAIL_TILE_PATH);

/** 웹: 앱 페이지(`/app/`) 기준 사이트 루트의 `trail-tiles/v1/` 절대 주소 (쿼리·해시 무시). 페이지 주소가 URL이 아니면 null */
export const resolvePageTrailTileBaseUrl = (pageUrl: string): string | null =>
  resolvePageFileUrl(pageUrl, TRAIL_TILE_PATH);
