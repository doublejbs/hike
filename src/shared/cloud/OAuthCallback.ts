import { OAuthCallbackKind } from './OAuthCallbackKind';

export const OAUTH_LOOPBACK_HOST = '127.0.0.1';
export const OAUTH_LOOPBACK_PORT = 47821;
export const OAUTH_CALLBACK_PATH = '/auth/callback';
/** 데스크탑 로그인 redirect URL. Supabase Redirect URLs에 그대로 등록한다 */
export const OAUTH_LOOPBACK_REDIRECT_URL = `http://${OAUTH_LOOPBACK_HOST}:${OAUTH_LOOPBACK_PORT}${OAUTH_CALLBACK_PATH}`;
/** 모바일 앱 딥링크 스킴 (iOS Info.plist URL 스킴·Android intent-filter와 같다) */
export const OAUTH_MOBILE_SCHEME = 'ridgeline';
/** 모바일 로그인 redirect URL. Supabase Redirect URLs에 그대로 등록한다 */
export const OAUTH_MOBILE_REDIRECT_URL = `${OAUTH_MOBILE_SCHEME}://auth/callback`;
/** code 쿼리가 있지만 길이·문자 조건을 어겼을 때의 오류 코드 */
export const OAUTH_INVALID_CODE_ERROR = 'invalid_code';
/** 오류 쿼리가 있지만 짧은 코드를 얻지 못했을 때의 오류 코드 */
export const OAUTH_UNKNOWN_ERROR = 'unknown';

export type OAuthCallbackResult =
  | { kind: OAuthCallbackKind.CODE; code: string }
  | { kind: OAuthCallbackKind.ERROR; errorCode: string }
  | { kind: OAuthCallbackKind.NONE };

const MAX_CODE_LENGTH = 2048;
/** 모바일 딥링크 콜백 URL 길이 상한 */
const MAX_MOBILE_CALLBACK_URL_LENGTH = 8192;
/** redirect URL 바로 뒤에 올 수 있는 문자 (쿼리·해시 시작) */
const MOBILE_CALLBACK_SUFFIX_STARTS = ['?', '#'];
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,200}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
const CODE_PARAM = 'code';
const ERROR_PARAM = 'error';
const ERROR_CODE_PARAM = 'error_code';
const ERROR_DESCRIPTION_PARAM = 'error_description';
const ERROR_PARAMS = [ERROR_PARAM, ERROR_CODE_PARAM, ERROR_DESCRIPTION_PARAM];

/** 웹 로그인 복귀 주소에서 앱이 읽는 쿼리 (code·error 계열). 소개 페이지의 이전 주소 판정도 쓴다 (F21) */
export const OAUTH_RETURN_PARAMS: readonly string[] = [CODE_PARAM, ...ERROR_PARAMS];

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

/** 콜백 URL(데스크탑 루프백·모바일 딥링크 또는 웹 현재 주소)의 쿼리를 해석한다. 오류 쿼리가 code보다 우선한다 */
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

/**
 * 모바일 딥링크로 받은 URL이 로그인 콜백인지. redirect URL과 같거나, 바로 뒤에 쿼리·해시가 이어져야 한다
 * (`ridgeline://auth/callbackx`·`ridgeline://evil/auth/callback` 등은 아니다). 8192자를 넘으면 거부한다.
 */
export const isMobileOAuthCallbackUrl = (url: string): boolean => {
  if (url.length > MAX_MOBILE_CALLBACK_URL_LENGTH || !url.startsWith(OAUTH_MOBILE_REDIRECT_URL)) {
    return false;
  }

  const suffix = url.slice(OAUTH_MOBILE_REDIRECT_URL.length);

  return suffix === '' || MOBILE_CALLBACK_SUFFIX_STARTS.includes(suffix.charAt(0));
};

/**
 * 앱으로 돌아오는 로그인의 redirect URL인지 (데스크탑 루프백·모바일 딥링크).
 * 이때는 페이지를 떠나지 않으므로 흐름 id를 탭 저장소에 남기지 않고, 브라우저에서 로그인을 기다린다.
 */
export const isAppReturnRedirectUrl = (redirectUrl: string): boolean =>
  redirectUrl === OAUTH_LOOPBACK_REDIRECT_URL || redirectUrl === OAUTH_MOBILE_REDIRECT_URL;
