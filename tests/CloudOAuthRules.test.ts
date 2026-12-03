import { describe, expect, it } from 'vitest';
import {
  OAUTH_CALLBACK_PATH,
  OAUTH_INVALID_CODE_ERROR,
  OAUTH_LOOPBACK_HOST,
  OAUTH_LOOPBACK_PORT,
  OAUTH_LOOPBACK_REDIRECT_URL,
  OAUTH_UNKNOWN_ERROR,
  parseOAuthCallback,
  stripOAuthParams,
} from '@shared/cloud/OAuthCallback';
import { OAuthCallbackKind } from '@shared/cloud/OAuthCallbackKind';
import { isAllowedAuthorizeUrl } from '@shared/cloud/OAuthUrlRule';

const ORIGIN = 'https://proj.supabase.co';
const AUTHORIZE = `${ORIGIN}/auth/v1/authorize?provider=google&redirect_to=http%3A%2F%2F127.0.0.1%3A47821%2Fauth%2Fcallback&code_challenge=abc&code_challenge_method=s256`;

describe('isAllowedAuthorizeUrl', () => {
  it('설정된 origin의 /auth/v1/authorize만 허용한다', () => {
    expect(isAllowedAuthorizeUrl(AUTHORIZE, ORIGIN)).toBe(true);
    expect(isAllowedAuthorizeUrl(`${ORIGIN}/auth/v1/authorize`, ORIGIN)).toBe(true);
  });

  it('origin 비교는 정규화된 값으로 한다 (끝 슬래시·대문자 호스트)', () => {
    expect(
      isAllowedAuthorizeUrl('https://PROJ.supabase.co/auth/v1/authorize?provider=kakao', `${ORIGIN}/`),
    ).toBe(true);
  });

  it('로컬 Supabase(http 루프백)도 origin이 같으면 허용한다', () => {
    expect(
      isAllowedAuthorizeUrl(
        'http://127.0.0.1:54321/auth/v1/authorize?provider=github',
        'http://127.0.0.1:54321',
      ),
    ).toBe(true);
  });

  it.each([
    'https://proj.supabase.co.evil.com/auth/v1/authorize',
    'https://proj.supabase.co@evil.com/auth/v1/authorize',
    'https://user:pw@proj.supabase.co/auth/v1/authorize',
    'https://evil.com/auth/v1/authorize?x=https://proj.supabase.co',
    'http://proj.supabase.co/auth/v1/authorize',
    'https://proj.supabase.co:444/auth/v1/authorize',
    'javascript:alert(1)//https://proj.supabase.co/auth/v1/authorize',
    'file:///auth/v1/authorize',
    'https://proj.supabase.co/auth/v1/authorize/../x',
    'https://proj.supabase.co/auth/v1/authorize/',
    'https://proj.supabase.co/auth/v1/authorizex',
    'https://proj.supabase.co/auth/v1/token',
    'https://proj.supabase.co/',
    '/auth/v1/authorize',
    '',
    'not a url',
  ])('그 밖의 URL은 거부한다: %s', (url) => {
    expect(isAllowedAuthorizeUrl(url, ORIGIN)).toBe(false);
  });

  it('4096자를 넘으면 거부한다', () => {
    const base = `${ORIGIN}/auth/v1/authorize?p=`;
    const exact = base + 'a'.repeat(4096 - base.length);

    expect(isAllowedAuthorizeUrl(exact, ORIGIN)).toBe(true);
    expect(isAllowedAuthorizeUrl(`${exact}a`, ORIGIN)).toBe(false);
  });

  it('설정 origin 자체가 잘못되면 거부한다', () => {
    expect(isAllowedAuthorizeUrl(AUTHORIZE, 'not a url')).toBe(false);
    expect(
      isAllowedAuthorizeUrl('http://proj.supabase.co/auth/v1/authorize', 'http://proj.supabase.co'),
    ).toBe(false);
  });
});

describe('OAuth 루프백 상수', () => {
  it('루프백 redirect URL은 호스트·포트·경로를 조합한다', () => {
    expect(OAUTH_LOOPBACK_HOST).toBe('127.0.0.1');
    expect(OAUTH_LOOPBACK_PORT).toBe(47821);
    expect(OAUTH_CALLBACK_PATH).toBe('/auth/callback');
    expect(OAUTH_LOOPBACK_REDIRECT_URL).toBe('http://127.0.0.1:47821/auth/callback');
  });
});

describe('parseOAuthCallback', () => {
  it('code를 꺼낸다', () => {
    expect(parseOAuthCallback(`${OAUTH_LOOPBACK_REDIRECT_URL}?code=abc-123_DEF`)).toEqual({
      kind: OAuthCallbackKind.CODE,
      code: 'abc-123_DEF',
    });
  });

  it('code 길이 경계 2048자는 허용, 2049자는 오류', () => {
    const code = 'c'.repeat(2048);

    expect(parseOAuthCallback(`https://localhost:5183/?code=${code}`)).toEqual({
      kind: OAuthCallbackKind.CODE,
      code,
    });
    expect(parseOAuthCallback(`https://localhost:5183/?code=${code}c`)).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_INVALID_CODE_ERROR,
    });
  });

  it('비었거나 제어문자가 든 code는 오류', () => {
    expect(parseOAuthCallback('https://localhost:5183/?code=')).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_INVALID_CODE_ERROR,
    });
    expect(parseOAuthCallback('https://localhost:5183/?code=ab%0Acd')).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_INVALID_CODE_ERROR,
    });
    expect(parseOAuthCallback('https://localhost:5183/?code=ab%7Fcd')).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_INVALID_CODE_ERROR,
    });
  });

  it('error 계열 쿼리는 짧은 코드만 돌려주고 원문 설명은 버린다', () => {
    const result = parseOAuthCallback(
      `${OAUTH_LOOPBACK_REDIRECT_URL}?error=access_denied&error_code=bad_oauth_state&error_description=%3Cscript%3E`,
    );

    expect(result).toEqual({ kind: OAuthCallbackKind.ERROR, errorCode: 'bad_oauth_state' });
    expect(JSON.stringify(result)).not.toContain('script');
  });

  it('error만 있으면 그 값을, code와 함께 와도 오류를 우선한다', () => {
    expect(parseOAuthCallback(`${OAUTH_LOOPBACK_REDIRECT_URL}?error=access_denied&code=abc`)).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: 'access_denied',
    });
  });

  it('설명만 있거나 코드 형식이 이상하면 unknown', () => {
    expect(parseOAuthCallback(`${OAUTH_LOOPBACK_REDIRECT_URL}?error_description=oops`)).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_UNKNOWN_ERROR,
    });
    expect(parseOAuthCallback(`${OAUTH_LOOPBACK_REDIRECT_URL}?error=%3Cb%3Ehi%3C%2Fb%3E`)).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_UNKNOWN_ERROR,
    });
    expect(parseOAuthCallback(`${OAUTH_LOOPBACK_REDIRECT_URL}?error=${'e'.repeat(201)}`)).toEqual({
      kind: OAuthCallbackKind.ERROR,
      errorCode: OAUTH_UNKNOWN_ERROR,
    });
  });

  it('관련 쿼리가 없거나 URL이 아니면 NONE', () => {
    expect(parseOAuthCallback('https://localhost:5183/?tab=plans')).toEqual({ kind: OAuthCallbackKind.NONE });
    expect(parseOAuthCallback('not a url')).toEqual({ kind: OAuthCallbackKind.NONE });
    expect(parseOAuthCallback('')).toEqual({ kind: OAuthCallbackKind.NONE });
  });
});

describe('stripOAuthParams', () => {
  it('code·error 계열·state만 지우고 다른 쿼리와 해시는 남긴다', () => {
    expect(
      stripOAuthParams(
        'https://localhost:5183/app/?tab=plans&code=abc&state=s&error=e&error_code=c&error_description=d#map',
      ),
    ).toBe('https://localhost:5183/app/?tab=plans#map');
  });

  it('쿼리가 모두 지워지면 물음표도 남기지 않는다', () => {
    expect(stripOAuthParams('https://localhost:5183/?code=abc')).toBe('https://localhost:5183/');
  });

  it('지울 것이 없으면 그대로, URL이 아니면 입력을 그대로 돌려준다', () => {
    expect(stripOAuthParams('https://localhost:5183/?tab=1')).toBe('https://localhost:5183/?tab=1');
    expect(stripOAuthParams('not a url')).toBe('not a url');
  });
});
