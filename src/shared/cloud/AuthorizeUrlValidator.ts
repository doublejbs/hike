import { isAllowedAuthorizeUrl } from './OAuthUrlRule';

/** 인가 URL 길이 상한 (OAuthUrlRule과 같다) */
const MAX_AUTHORIZE_URL_LENGTH = 4096;
const MISSING_CONFIG_MESSAGE = '서버 설정이 없어 로그인할 수 없습니다.';
const INVALID_INPUT_MESSAGE = '요청 값이 올바르지 않습니다.';
const DISALLOWED_URL_MESSAGE = '허용되지 않은 로그인 주소입니다.';

/**
 * beginOAuth 경계(데스크탑 IPC·웹 어댑터 공용) 입력 검증: 문자열·길이를 확인하고
 * 설정된 Supabase origin의 /auth/v1/authorize URL만 통과시킨다. 실패 메시지에는 URL을 넣지 않는다.
 */
export const validateAuthorizeUrl = (value: unknown, supabaseOrigin: string | null): string => {
  if (supabaseOrigin === null) {
    throw new Error(MISSING_CONFIG_MESSAGE);
  }

  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_AUTHORIZE_URL_LENGTH) {
    throw new Error(INVALID_INPUT_MESSAGE);
  }

  if (!isAllowedAuthorizeUrl(value, supabaseOrigin)) {
    throw new Error(DISALLOWED_URL_MESSAGE);
  }

  return value;
};
