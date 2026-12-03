import { isAllowedServerProtocol } from './CloudConfig';

const MAX_AUTHORIZE_URL_LENGTH = 4096;
const AUTHORIZE_PATH = '/auth/v1/authorize';

const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

/**
 * 시스템 브라우저로 열 OAuth 인가 URL인지 판정한다.
 * 문자열 접두사가 아니라 파싱 결과로 비교한다: origin 정확히 일치, pathname 정확히 /auth/v1/authorize,
 * 사용자 정보 없음, https(로컬 Supabase는 루프백 http), 4096자 이하.
 */
export const isAllowedAuthorizeUrl = (url: string, supabaseOrigin: string): boolean => {
  if (url.length > MAX_AUTHORIZE_URL_LENGTH) {
    return false;
  }

  const target = parseUrl(url);
  const server = parseUrl(supabaseOrigin);

  if (target === null || server === null || !isAllowedServerProtocol(target)) {
    return false;
  }

  if (target.username !== '' || target.password !== '') {
    return false;
  }

  return target.origin === server.origin && target.pathname === AUTHORIZE_PATH;
};
