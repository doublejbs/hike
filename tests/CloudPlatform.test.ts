import { describe, expect, it } from 'vitest';
import { validateAuthorizeUrl } from '@shared/cloud/AuthorizeUrlValidator';
import { resolveCloudOrigin } from '@shared/cloud/CloudEnvOrigin';
import {
  buildContentSecurityPolicy,
  buildWebContentSecurityPolicy,
} from '@shared/security/ContentSecurityPolicy';
import type { OAuthLocation } from '@web/OAuthRedirectAdapter';
import { createOAuthRedirectAdapter } from '@web/OAuthRedirectAdapter';

const ORIGIN = 'https://proj.supabase.co';
const AUTHORIZE_URL = `${ORIGIN}/auth/v1/authorize?provider=google&code_challenge=abc&code_challenge_method=s256`;
const ANON_KEY = 'a'.repeat(40);
const PENDING = 'pending';

const createLocation = (): OAuthLocation & { assigned: string[] } => {
  const assigned: string[] = [];

  return {
    assigned,
    origin: 'https://ridgeline.example',
    pathname: '/app/',
    assign: (url: string) => {
      assigned.push(url);
    },
  };
};

const readState = async <T>(promise: Promise<T>): Promise<T | string> =>
  Promise.race([promise, new Promise<string>((resolve) => setTimeout(() => resolve(PENDING), 20))]);

const readDirective = (policy: string, name: string): string[] =>
  policy
    .split('; ')
    .find((directive) => directive.startsWith(`${name} `))
    ?.split(' ')
    .slice(1) ?? [];

describe('validateAuthorizeUrl (데스크탑 IPC·웹 공용 인가 URL 검증)', () => {
  it('설정된 origin의 인가 URL이면 그대로 돌려준다', () => {
    expect(validateAuthorizeUrl(AUTHORIZE_URL, ORIGIN)).toBe(AUTHORIZE_URL);
  });

  it('서버 설정이 없으면 한글 메시지로 던진다', () => {
    expect(() => validateAuthorizeUrl(AUTHORIZE_URL, null)).toThrow(/서버 설정/);
  });

  it.each([
    ['문자열 아님', 42],
    ['빈 문자열', ''],
    ['너무 긴 URL', `${AUTHORIZE_URL}&x=${'a'.repeat(5000)}`],
    ['다른 origin', 'https://evil.example/auth/v1/authorize'],
    ['다른 경로', `${ORIGIN}/auth/v1/token`],
    ['http', 'http://proj.supabase.co/auth/v1/authorize'],
  ])('%s는 거부한다 (URL을 메시지에 넣지 않는다)', (_name, value) => {
    expect(() => validateAuthorizeUrl(value, ORIGIN)).toThrow(/[가-힣]/);

    try {
      validateAuthorizeUrl(value, ORIGIN);
    } catch (error) {
      expect((error as Error).message).not.toContain('evil');
    }
  });
});

describe('OAuthRedirectAdapter (웹 로그인 리디렉션)', () => {
  it('redirect URL은 현재 페이지의 origin + pathname (쿼리·해시 제외)', async () => {
    const adapter = createOAuthRedirectAdapter({ getLocation: createLocation, supabaseOrigin: ORIGIN });

    await expect(adapter.getOAuthRedirectUrl()).resolves.toBe('https://ridgeline.example/app/');
  });

  it('허용된 인가 URL로 페이지를 이동시키고 resolve하지 않는다', async () => {
    const location = createLocation();
    const adapter = createOAuthRedirectAdapter({ getLocation: () => location, supabaseOrigin: ORIGIN });
    const result = adapter.beginOAuth(AUTHORIZE_URL);

    await expect(readState(result)).resolves.toBe(PENDING);
    expect(location.assigned).toEqual([AUTHORIZE_URL]);
  });

  it.each([
    'https://evil.example/auth/v1/authorize?provider=google',
    `${ORIGIN}/auth/v1/logout`,
    'javascript:alert(1)',
  ])('허용되지 않은 URL(%s)은 이동하지 않고 reject', async (url) => {
    const location = createLocation();
    const adapter = createOAuthRedirectAdapter({ getLocation: () => location, supabaseOrigin: ORIGIN });

    await expect(adapter.beginOAuth(url)).rejects.toThrow(/[가-힣]/);
    expect(location.assigned).toEqual([]);
  });

  it('서버 설정이 없으면 reject', async () => {
    const location = createLocation();
    const adapter = createOAuthRedirectAdapter({ getLocation: () => location, supabaseOrigin: null });

    await expect(adapter.beginOAuth(AUTHORIZE_URL)).rejects.toThrow(/서버 설정/);
    expect(location.assigned).toEqual([]);
  });
});

describe('resolveCloudOrigin (빌드 시 CSP용 origin)', () => {
  it('설정이 올바르면 origin을 돌려준다', () => {
    expect(resolveCloudOrigin({ VITE_SUPABASE_URL: `${ORIGIN}/`, VITE_SUPABASE_ANON_KEY: ANON_KEY })).toBe(
      ORIGIN,
    );
  });

  it.each([
    ['설정 없음', {}],
    ['키 없음', { VITE_SUPABASE_URL: ORIGIN }],
    ['잘못된 URL', { VITE_SUPABASE_URL: `${ORIGIN}/rest`, VITE_SUPABASE_ANON_KEY: ANON_KEY }],
    ['http', { VITE_SUPABASE_URL: 'http://proj.supabase.co', VITE_SUPABASE_ANON_KEY: ANON_KEY }],
    ['잘못된 키', { VITE_SUPABASE_URL: ORIGIN, VITE_SUPABASE_ANON_KEY: 'short' }],
  ])('%s이면 undefined', (_name, env: Record<string, string>) => {
    expect(resolveCloudOrigin(env)).toBeUndefined();
  });
});

describe('CSP의 Supabase origin', () => {
  it('origin을 주면 데스크탑 connect-src에 그 origin 하나만 더한다 (wss 없음)', () => {
    const base = readDirective(buildContentSecurityPolicy(), 'connect-src');
    const withCloud = readDirective(buildContentSecurityPolicy([], ORIGIN), 'connect-src');

    expect(withCloud).toEqual([...base, ORIGIN]);
    expect(buildContentSecurityPolicy([], ORIGIN)).not.toContain('wss:');
  });

  it('origin을 주면 웹 connect-src에 그 origin 하나만 더한다 (wss 없음)', () => {
    const base = readDirective(buildWebContentSecurityPolicy(), 'connect-src');
    const withCloud = readDirective(buildWebContentSecurityPolicy(ORIGIN), 'connect-src');

    expect(withCloud).toEqual([...base, ORIGIN]);
    expect(buildWebContentSecurityPolicy(ORIGIN)).not.toContain('wss:');
  });

  it('origin이 없으면 정책이 바뀌지 않는다', () => {
    expect(buildContentSecurityPolicy([], undefined)).toBe(buildContentSecurityPolicy());
    expect(buildWebContentSecurityPolicy(undefined)).toBe(buildWebContentSecurityPolicy());
  });

  it('dev 서버 소스와 함께 써도 origin은 connect-src에만 한 번 들어간다', () => {
    const dev = buildContentSecurityPolicy(['https://localhost:5173', 'wss://localhost:5173'], ORIGIN);

    expect(readDirective(dev, 'connect-src').filter((source) => source === ORIGIN)).toHaveLength(1);
    expect(readDirective(dev, 'img-src')).not.toContain(ORIGIN);
  });

  it.each([`${ORIGIN}/path`, `${ORIGIN}; script-src *`, 'not a url', 'ftp://proj.supabase.co', ''])(
    'origin 형식이 아니면(%s) 무시한다',
    (value) => {
      expect(buildContentSecurityPolicy([], value)).toBe(buildContentSecurityPolicy());
      expect(buildWebContentSecurityPolicy(value)).toBe(buildWebContentSecurityPolicy());
    },
  );
});
