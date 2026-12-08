/** 웹 앱 페이지 디렉터리 이름 — 사이트 루트는 소개 페이지, 앱은 `<사이트>/app/` (F21) */
export const WEB_APP_SEGMENT = 'app';

/** 끝 슬래시 없이 들어온 앱 경로 */
const APP_PATH_WITHOUT_SLASH = `/${WEB_APP_SEGMENT}`;
/** 요청 URL을 해석할 때 쓰는 임의 기준 (경로·쿼리만 본다) */
const REQUEST_BASE = 'http://localhost';

/**
 * 요청 경로(쿼리 포함)가 끝 슬래시 없는 `/app`이면 쿼리를 유지한 `/app/` 경로를, 아니면 null.
 * dev·preview 서버가 쓴다 (배포에서는 vercel.json `trailingSlash: true`가 308로 같은 일을 한다).
 * `/app`에서 앱을 그대로 띄우면 상대 주소와 OAuth redirect URL(`/app`)이 어긋나므로 넘긴다
 */
export const resolveAppTrailingSlashPath = (requestUrl: string): string | null => {
  let url: URL;

  try {
    url = new URL(requestUrl, REQUEST_BASE);
  } catch {
    return null;
  }

  if (url.pathname !== APP_PATH_WITHOUT_SLASH) {
    return null;
  }

  return `${APP_PATH_WITHOUT_SLASH}/${url.search}`;
};
