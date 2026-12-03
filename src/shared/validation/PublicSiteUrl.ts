import { validateHttpsUrl } from './InputValidator';

/** 웹 빌드 루트(dist-web/)에 복사되는 개인정보처리방침 파일 (src/web/public/Privacy.html) */
export const PRIVACY_POLICY_FILE_NAME = 'Privacy.html';

/** 검증기(https만, 2048자 이하, 사용자 정보 없음)를 통과하면 그 URL, 아니면 null */
const toSafeHttpsUrl = (value: string): string | null => {
  try {
    return validateHttpsUrl(value);
  } catch {
    return null;
  }
};

/**
 * 배포된 웹 주소(데스크탑의 VITE_PUBLIC_SITE_URL)에서 개인정보처리방침 주소를 만든다.
 * https만, 사용자 정보·쿼리·해시가 없어야 하며, 경로가 있으면 그 아래 파일로 본다. 비었거나 잘못된 값이면 null.
 */
export const buildPrivacyPolicyUrl = (siteUrl: unknown): string | null => {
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

  return toSafeHttpsUrl(`${url.origin}${basePath}${PRIVACY_POLICY_FILE_NAME}`);
};

/** 웹: 현재 페이지 주소 기준 `./Privacy.html`의 절대 주소 (쿼리·해시 무시). 페이지 주소가 URL이 아니면 null */
export const resolvePagePrivacyPolicyUrl = (pageUrl: string): string | null => {
  try {
    return new URL(`./${PRIVACY_POLICY_FILE_NAME}`, pageUrl).href;
  } catch {
    return null;
  }
};
