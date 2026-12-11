import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigEnv } from 'vite';
import {
  PORTONE_CHANNEL_KEY_BUILD_ERROR_MESSAGE,
  PORTONE_STORE_ID_BUILD_ERROR_MESSAGE,
  assertClientSafeCloudEnv,
  findSecretKeyBuildError,
} from '@shared/cloud/CloudBuildGuard';
import {
  PORTONE_CHECKOUT_ORIGIN,
  PORTONE_SDK_ORIGIN,
  buildContentSecurityPolicy,
  buildMobileContentSecurityPolicy,
  buildWebContentSecurityPolicy,
} from '@shared/security/ContentSecurityPolicy';

const VALID_URL = 'https://proj.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_abcdefghijklmnopqrstuvwxyz';
const STORE_ID = 'store-11111111-2222-3333-4444-555555555555';
const CHANNEL_KEY = 'channel-key-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
/** 클라이언트 값 자리에 잘못 넣을 수 있는 비밀 값 (가짜) */
const MISPLACED_VALUES = ['fake-portone-v2-api-secret-0123456789abcdef', 'whsec_ZmFrZS13ZWJob29rLXNlY3JldA==', ' garbage '];

const readDirective = (policy: string, name: string): string[] =>
  policy
    .split('; ')
    .find((directive) => directive.startsWith(`${name} `))
    ?.split(' ')
    .slice(1) ?? [];

describe('CloudBuildGuard — 포트원 클라이언트 값 형식 검사 (F14)', () => {
  it.each(MISPLACED_VALUES)('VITE_PORTONE_STORE_ID가 Store ID 형식이 아니면(%s) 값 없는 한글 메시지', (value) => {
    const env = { VITE_SUPABASE_URL: VALID_URL, VITE_SUPABASE_ANON_KEY: PUBLISHABLE_KEY, VITE_PORTONE_STORE_ID: value };
    const message = findSecretKeyBuildError(env);

    expect(message).toBe(PORTONE_STORE_ID_BUILD_ERROR_MESSAGE);
    expect(message).toMatch(/[가-힣]/);
    expect(message).not.toContain(value.trim());
    expect(() => assertClientSafeCloudEnv(env)).toThrow(PORTONE_STORE_ID_BUILD_ERROR_MESSAGE);
  });

  it.each(MISPLACED_VALUES)('VITE_PORTONE_CHANNEL_KEY가 채널 키 형식이 아니면(%s) 값 없는 한글 메시지', (value) => {
    const env = { VITE_SUPABASE_URL: VALID_URL, VITE_PORTONE_STORE_ID: STORE_ID, VITE_PORTONE_CHANNEL_KEY: value };
    const message = findSecretKeyBuildError(env);

    expect(message).toBe(PORTONE_CHANNEL_KEY_BUILD_ERROR_MESSAGE);
    expect(message).not.toContain(value.trim());
    expect(() => assertClientSafeCloudEnv(env)).toThrow(PORTONE_CHANNEL_KEY_BUILD_ERROR_MESSAGE);
  });

  it.each([
    [undefined, undefined],
    ['', ''],
    ['  ', undefined],
    [STORE_ID, CHANNEL_KEY],
    [STORE_ID, undefined],
    [undefined, CHANNEL_KEY],
  ])('없음·올바른 형식(%j, %j)은 빌드를 막지 않는다', (storeId, channelKey) => {
    expect(
      findSecretKeyBuildError({
        VITE_SUPABASE_URL: VALID_URL,
        VITE_SUPABASE_ANON_KEY: PUBLISHABLE_KEY,
        VITE_PORTONE_STORE_ID: storeId,
        VITE_PORTONE_CHANNEL_KEY: channelKey,
      }),
    ).toBeNull();
  });

  it('이전 결제사 변수(VITE_TOSS_CLIENT_KEY)는 더 이상 검사하지 않는다', () => {
    expect(findSecretKeyBuildError({ VITE_SUPABASE_URL: VALID_URL, VITE_TOSS_CLIENT_KEY: 'test_sk_x' })).toBeNull();
  });
});

describe('빌드 설정 파일 — 포트원 클라이언트 값 형식이 틀리면 build·serve 모두 실패', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const stubMisplacedSecret = () => {
    vi.stubEnv('VITE_SUPABASE_URL', VALID_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLISHABLE_KEY);
    vi.stubEnv('VITE_PORTONE_STORE_ID', 'fake-portone-v2-api-secret-0123456789abcdef');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  };

  it.each(['build', 'serve'] as const)('electron.vite.config.ts (%s)', async (command) => {
    stubMisplacedSecret();

    const { default: config } = await import('../electron.vite.config');
    const run = () => (config as (env: ConfigEnv) => unknown)({ command, mode: 'production' } as ConfigEnv);

    expect(run).toThrow(PORTONE_STORE_ID_BUILD_ERROR_MESSAGE);
  });

  it.each(['build', 'serve'] as const)('vite.web.config.ts (%s)', async (command) => {
    stubMisplacedSecret();

    const { default: config } = await import('../vite.web.config');
    const run = () => (config as (env: ConfigEnv) => unknown)({ command, mode: 'production' } as ConfigEnv);

    expect(run).toThrow(PORTONE_STORE_ID_BUILD_ERROR_MESSAGE);
  });

  it('올바른 Store ID·채널 키면 두 설정 모두 정상으로 만든다', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', VALID_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLISHABLE_KEY);
    vi.stubEnv('VITE_PORTONE_STORE_ID', STORE_ID);
    vi.stubEnv('VITE_PORTONE_CHANNEL_KEY', CHANNEL_KEY);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { default: electronConfig } = await import('../electron.vite.config');
    const { default: webConfig } = await import('../vite.web.config');

    expect(
      (electronConfig as (env: ConfigEnv) => unknown)({ command: 'build', mode: 'production' } as ConfigEnv),
    ).toBeTruthy();
    expect((webConfig as (env: ConfigEnv) => unknown)({ command: 'build', mode: 'production' } as ConfigEnv)).toBeTruthy();
  });
});

describe('CSP — 포트원 결제는 웹 정책에만 (F14)', () => {
  it('웹: script-src에 SDK origin, frame-src·connect-src에 포트원 결제 서버', () => {
    const web = buildWebContentSecurityPolicy();

    expect(PORTONE_SDK_ORIGIN).toBe('https://cdn.portone.io');
    expect(PORTONE_CHECKOUT_ORIGIN).toBe('https://checkout-service.prod.iamport.co');
    expect(readDirective(web, 'script-src')).toEqual(["'self'", PORTONE_SDK_ORIGIN]);
    expect(readDirective(web, 'frame-src')).toEqual([PORTONE_CHECKOUT_ORIGIN]);
    expect(readDirective(web, 'connect-src')).toContain(PORTONE_CHECKOUT_ORIGIN);
    // 이전 결제사 도메인은 남기지 않는다
    expect(web).not.toContain('tosspayments');
    // 다른 지시문(이미지·폰트·form-action)은 넓히지 않는다
    expect(readDirective(web, 'img-src').join(' ')).not.toContain('portone');
    expect(readDirective(web, 'img-src').join(' ')).not.toContain('iamport');
    expect(readDirective(web, 'form-action')).toEqual(["'none'"]);
  });

  it('데스크탑 정책(production·dev)·모바일 정책에는 포트원 도메인이 없다', () => {
    for (const policy of [
      buildContentSecurityPolicy(),
      buildContentSecurityPolicy([], VALID_URL),
      buildContentSecurityPolicy(['https://localhost:5173', 'wss://localhost:5173']),
      buildMobileContentSecurityPolicy(VALID_URL),
    ]) {
      expect(policy).not.toContain('portone');
      expect(policy).not.toContain('iamport');
      expect(policy).not.toContain('frame-src');
    }
  });

  it('Supabase origin을 주어도 포트원 결제 서버는 그대로 한 번만 들어간다', () => {
    const web = buildWebContentSecurityPolicy(VALID_URL);

    expect(readDirective(web, 'connect-src').filter((source) => source.includes('iamport'))).toHaveLength(1);
    expect(readDirective(web, 'connect-src').at(-1)).toBe(VALID_URL);
  });
});
