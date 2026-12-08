/** 잠깐 앱을 두었던 경로 (F21 — 앱은 다시 사이트 루트로 옮겼다) */
const LEGACY_APP_PATH = '/app';
/** 끝 슬래시 없이 들어온 소개 페이지 경로 */
const ABOUT_PATH_WITHOUT_SLASH = '/about';
/** 요청 URL을 해석할 때 쓰는 임의 기준 (경로·쿼리만 본다) */
const REQUEST_BASE = 'http://localhost';

/**
 * 배포의 `trailingSlash: true`처럼, 끝 슬래시가 없고 마지막 세그먼트에 확장자(.)가 없으면 끝 슬래시를 붙인다
 */
const appendTrailingSlash = (pathname: string): string => {
  if (pathname.endsWith('/')) {
    return pathname;
  }

  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);

  return lastSegment.includes('.') ? pathname : `${pathname}/`;
};

/**
 * dev·preview 서버가 넘길 경로(쿼리 포함)를, 넘길 필요가 없으면 null.
 * 배포(vercel.json `trailingSlash` → `redirects` `/app/:path(.*)` → `/:path`)의 최종 목적지와 같은 곳으로 한 번에 넘긴다.
 * - `/app`·`/app/` → `/`, `/app/x/y` → `/x/y/`, `/app/index.html` → `/index.html` (쿼리 유지 — 로그인·결제 복귀, 구독 화면)
 * - `/about` → `/about/` (상대 주소가 소개 페이지 디렉터리를 기준으로 풀리게)
 * 해시는 브라우저가 유지한다 (F21)
 */
export const resolveDevRedirectPath = (requestUrl: string): string | null => {
  let url: URL;

  try {
    url = new URL(requestUrl, REQUEST_BASE);
  } catch {
    return null;
  }

  const { pathname, search } = url;

  if (pathname === LEGACY_APP_PATH || pathname.startsWith(`${LEGACY_APP_PATH}/`)) {
    const rest = pathname.slice(LEGACY_APP_PATH.length + 1);

    return `${appendTrailingSlash(`/${rest}`)}${search}`;
  }

  if (pathname === ABOUT_PATH_WITHOUT_SLASH) {
    return `${ABOUT_PATH_WITHOUT_SLASH}/${search}`;
  }

  return null;
};
