import { OAuthCallbackKind } from './OAuthCallbackKind';

export const OAUTH_LOOPBACK_HOST = '127.0.0.1';
export const OAUTH_LOOPBACK_PORT = 47821;
export const OAUTH_CALLBACK_PATH = '/auth/callback';
/** 데스크탑 로그인 redirect URL. Supabase Redirect URLs에 그대로 등록한다 */
export const OAUTH_LOOPBACK_REDIRECT_URL = `http://${OAUTH_LOOPBACK_HOST}:${OAUTH_LOOPBACK_PORT}${OAUTH_CALLBACK_PATH}`;
/** code 쿼리가 있지만 길이·문자 조건을 어겼을 때의 오류 코드 */
export const OAUTH_INVALID_CODE_ERROR = 'invalid_code';
/** 오류 쿼리가 있지만 짧은 코드를 얻지 못했을 때의 오류 코드 */
export const OAUTH_UNKNOWN_ERROR = 'unknown';

export type OAuthCallbackResult =
  | { kind: OAuthCallbackKind.CODE; code: string }
  | { kind: OAuthCallbackKind.ERROR; errorCode: string }
  | { kind: OAuthCallbackKind.NONE };

const MAX_CODE_LENGTH = 2048;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,200}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
const CODE_PARAM = 'code';
const ERROR_PARAM = 'error';
const ERROR_CODE_PARAM = 'error_code';
const ERROR_DESCRIPTION_PARAM = 'error_description';
const ERROR_PARAMS = [ERROR_PARAM, ERROR_CODE_PARAM, ERROR_DESCRIPTION_PARAM];
/** 로그인 후 주소에서 지울 쿼리 */
const OAUTH_PARAMS = [CODE_PARAM, 'state', ...ERROR_PARAMS];

const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

const isValidCode = (code: string): boolean =>
  code.length >= 1 && code.length <= MAX_CODE_LENGTH && !CONTROL_CHARACTER_PATTERN.test(code);

/** error_code → error 순으로 짧은 코드(영숫자·_.-, 200자 이하)를 고른다. 원문 설명은 쓰지 않는다 */
const pickErrorCode = (params: URLSearchParams): string => {
  for (const name of [ERROR_CODE_PARAM, ERROR_PARAM]) {
    const value = params.get(name);

    if (value !== null && ERROR_CODE_PATTERN.test(value)) {
      return value;
    }
  }

  return OAUTH_UNKNOWN_ERROR;
};

/** 콜백 URL(데스크탑 루프백 또는 웹 현재 주소)의 쿼리를 해석한다. 오류 쿼리가 code보다 우선한다 */
export const parseOAuthCallback = (url: string): OAuthCallbackResult => {
  const parsed = parseUrl(url);

  if (parsed === null) {
    return { kind: OAuthCallbackKind.NONE };
  }

  const params = parsed.searchParams;

  if (ERROR_PARAMS.some((name) => params.has(name))) {
    return { kind: OAuthCallbackKind.ERROR, errorCode: pickErrorCode(params) };
  }

  const code = params.get(CODE_PARAM);

  if (code === null) {
    return { kind: OAuthCallbackKind.NONE };
  }

  if (!isValidCode(code)) {
    return { kind: OAuthCallbackKind.ERROR, errorCode: OAUTH_INVALID_CODE_ERROR };
  }

  return { kind: OAuthCallbackKind.CODE, code };
};

/** code·state·error 계열 쿼리를 지운 URL (다른 쿼리·해시 유지). URL이 아니면 입력을 그대로 돌려준다 */
export const stripOAuthParams = (url: string): string => {
  const parsed = parseUrl(url);

  if (parsed === null) {
    return url;
  }

  if (!OAUTH_PARAMS.some((name) => parsed.searchParams.has(name))) {
    return url;
  }

  for (const name of OAUTH_PARAMS) {
    parsed.searchParams.delete(name);
  }

  return parsed.toString();
};
