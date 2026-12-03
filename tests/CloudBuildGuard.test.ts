import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigEnv } from 'vite';
import {
  SECRET_KEY_BUILD_ERROR_MESSAGE,
  assertClientSafeCloudEnv,
  findSecretKeyBuildError,
} from '@shared/cloud/CloudBuildGuard';

const VALID_URL = 'https://proj.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_abcdefghijklmnopqrstuvwxyz';

/** 서명 없는 테스트용 JWT */
const createJwt = (payload: Record<string, unknown>): string => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.c2lnbmF0dXJlLXNpZ25hdHVyZQ`;
};

const SERVICE_ROLE_KEY = createJwt({ role: 'service_role', iss: 'dummy-build-guard' });

/** JWT의 payload 부분 끝에 padding을 덧붙인다 */
const withPayloadPadding = (jwt: string, padding: string): string => {
  const [header, payload, signature] = jwt.split('.');

  return `${header}.${payload}${padding}.${signature}`;
};
const SECRET_PREFIX_KEY = 'sb_secret_dummybuildguard0123456789';

describe('CloudBuildGuard — 비밀 키 빌드 차단', () => {
  it.each([
    ['service_role JWT', SERVICE_ROLE_KEY],
    ['sb_secret_ 키', SECRET_PREFIX_KEY],
  ])('%s 이면 키 값을 담지 않은 한글 메시지를 돌려준다', (_name, key) => {
    const message = findSecretKeyBuildError({ VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: key });

    expect(message).toBe(SECRET_KEY_BUILD_ERROR_MESSAGE);
    expect(message).toMatch(/[가-힣]/);
    expect(message).not.toContain(key);
  });

  it('URL이 없거나 잘못돼도 비밀 키면 막는다', () => {
    expect(findSecretKeyBuildError({ VITE_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY })).toBe(
      SECRET_KEY_BUILD_ERROR_MESSAGE,
    );
    expect(
      findSecretKeyBuildError({
        VITE_SUPABASE_URL: 'http://bad.example',
        VITE_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY,
      }),
    ).toBe(SECRET_KEY_BUILD_ERROR_MESSAGE);
  });

  it('설정 없음·형식 오류·공개 키는 빌드를 막지 않는다', () => {
    expect(findSecretKeyBuildError({})).toBeNull();
    expect(
      findSecretKeyBuildError({ VITE_SUPABASE_URL: 'not a url', VITE_SUPABASE_ANON_KEY: 'short' }),
    ).toBeNull();
    expect(
      findSecretKeyBuildError({ VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: PUBLISHABLE_KEY }),
    ).toBeNull();
    expect(
      findSecretKeyBuildError({
        VITE_SUPABASE_URL: VALID_URL,
        VITE_SUPABASE_ANON_KEY: createJwt({ role: 'anon' }),
      }),
    ).toBeNull();
  });

  it.each([
    ['Bearer 접두사가 붙은 sb_secret_ 키', `Bearer ${SECRET_PREFIX_KEY}`],
    ['따옴표로 감싼 sb_secret_ 키', `"${SECRET_PREFIX_KEY}"`],
    ['앞뒤 공백·작은따옴표가 붙은 sb_secret_ 키', ` '${SECRET_PREFIX_KEY}' `],
    ['앞에 다른 글자가 붙은 sb_secret_ 키', `x${SECRET_PREFIX_KEY}`],
    ['Bearer 접두사가 붙은 service_role JWT', `Bearer ${SERVICE_ROLE_KEY}`],
    ['따옴표로 감싼 service_role JWT', `"${SERVICE_ROLE_KEY}"`],
    ['앞뒤에 다른 글자가 붙은 service_role JWT', `key=${SERVICE_ROLE_KEY};`],
    [
      'anon JWT 뒤에 공백으로 이어 붙인 service_role JWT',
      `${createJwt({ role: 'anon' })} ${SERVICE_ROLE_KEY}`,
    ],
    ['payload 끝에 = 패딩 3개를 덧붙인 service_role JWT', withPayloadPadding(SERVICE_ROLE_KEY, '===')],
    ['payload 끝에 %3D를 덧붙인 service_role JWT', withPayloadPadding(SERVICE_ROLE_KEY, '%3D')],
    ['payload 끝에 %3d%3D를 덧붙인 service_role JWT', withPayloadPadding(SERVICE_ROLE_KEY, '%3d%3D')],
  ])('형식이 어긋나도 비밀 키가 들어 있으면 막는다 — %s', (_name, key) => {
    const message = findSecretKeyBuildError({ VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: key });

    expect(message).toBe(SECRET_KEY_BUILD_ERROR_MESSAGE);
    expect(message).not.toContain(key.trim());
  });

  it('형식이 어긋난 공개 키(anon JWT·sb_publishable_)는 형식 오류일 뿐 빌드를 막지 않는다', () => {
    for (const key of [
      `Bearer ${createJwt({ role: 'anon' })}`,
      `"${PUBLISHABLE_KEY}"`,
      `Bearer ${PUBLISHABLE_KEY}`,
    ]) {
      expect(
        findSecretKeyBuildError({ VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: key }),
      ).toBeNull();
    }
  });

  it('assertClientSafeCloudEnv는 비밀 키면 키 값 없는 메시지로 throw 한다', () => {
    let thrown: unknown = null;

    try {
      assertClientSafeCloudEnv({ VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: SERVICE_ROLE_KEY });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(SECRET_KEY_BUILD_ERROR_MESSAGE);
    expect(JSON.stringify(thrown)).not.toContain(SERVICE_ROLE_KEY);
    expect(() => assertClientSafeCloudEnv({ VITE_SUPABASE_ANON_KEY: PUBLISHABLE_KEY })).not.toThrow();
  });
});

describe('빌드 설정 파일 — build·serve 모두 비밀 키면 실패', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const stubSecretEnv = () => {
    vi.stubEnv('VITE_SUPABASE_URL', VALID_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', SERVICE_ROLE_KEY);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  };

  it.each(['build', 'serve'] as const)('electron.vite.config.ts (%s)', async (command) => {
    stubSecretEnv();

    const { default: config } = await import('../electron.vite.config');
    const run = () => (config as (env: ConfigEnv) => unknown)({ command, mode: 'production' } as ConfigEnv);

    expect(run).toThrow(SECRET_KEY_BUILD_ERROR_MESSAGE);
  });

  it.each(['build', 'serve'] as const)('vite.web.config.ts (%s)', async (command) => {
    stubSecretEnv();

    const { default: config } = await import('../vite.web.config');
    const run = () => (config as (env: ConfigEnv) => unknown)({ command, mode: 'production' } as ConfigEnv);

    expect(run).toThrow(SECRET_KEY_BUILD_ERROR_MESSAGE);
  });

  it('공개 키면 두 설정 모두 정상으로 만든다', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', VALID_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLISHABLE_KEY);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { default: electronConfig } = await import('../electron.vite.config');
    const { default: webConfig } = await import('../vite.web.config');

    expect(
      (electronConfig as (env: ConfigEnv) => unknown)({ command: 'build', mode: 'production' } as ConfigEnv),
    ).toBeTruthy();
    expect(
      (webConfig as (env: ConfigEnv) => unknown)({ command: 'build', mode: 'production' } as ConfigEnv),
    ).toBeTruthy();
  });
});
