import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigEnv } from 'vite';
import {
  TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE,
  assertClientSafeCloudEnv,
  findSecretKeyBuildError,
} from '@shared/cloud/CloudBuildGuard';
import {
  TOSS_PAYMENT_SOURCES,
  TOSS_SDK_ORIGIN,
  buildContentSecurityPolicy,
  buildWebContentSecurityPolicy,
} from '@shared/security/ContentSecurityPolicy';

const VALID_URL = 'https://proj.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_abcdefghijklmnopqrstuvwxyz';
const CLIENT_KEY = 'test_ck_ABCDEFGH1234567890';
const SECRET_KEYS = ['test_sk_ABCDEFGH1234567890', 'live_sk_ABCDEFGH1234567890', 'test_gsk_ABCDEFGH1234567890', ' x_sk_y '];

const readDirective = (policy: string, name: string): string[] =>
  policy
    .split('; ')
    .find((directive) => directive.startsWith(`${name} `))
    ?.split(' ')
    .slice(1) ?? [];

describe('CloudBuildGuard — 토스 시크릿 키 빌드 차단 (F14)', () => {
  it.each(SECRET_KEYS)('VITE_TOSS_CLIENT_KEY에 시크릿 키(%s)가 있으면 키 값 없는 한글 메시지', (key) => {
    const message = findSecretKeyBuildError({
      VITE_SUPABASE_URL: VALID_URL,
      VITE_SUPABASE_ANON_KEY: PUBLISHABLE_KEY,
      VITE_TOSS_CLIENT_KEY: key,
    });

    expect(message).toBe(TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE);
    expect(message).toMatch(/[가-힣]/);
    expect(message).not.toContain(key.trim());
    expect(() =>
      assertClientSafeCloudEnv({ VITE_SUPABASE_URL: VALID_URL, VITE_TOSS_CLIENT_KEY: key }),
    ).toThrow(TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE);
  });

  it.each([undefined, '', CLIENT_KEY, 'live_ck_ABCDEFGH1234567890', 'test_gck_ABCDEFGH1234567890', 'garbage'])(
    '클라이언트 키·없음·형식 오류(%s)는 빌드를 막지 않는다',
    (key) => {
      expect(
        findSecretKeyBuildError({
          VITE_SUPABASE_URL: VALID_URL,
          VITE_SUPABASE_ANON_KEY: PUBLISHABLE_KEY,
          VITE_TOSS_CLIENT_KEY: key,
        }),
      ).toBeNull();
    },
  );
});

describe('빌드 설정 파일 — 토스 시크릿 키면 build·serve 모두 실패', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const stubTossSecret = () => {
    vi.stubEnv('VITE_SUPABASE_URL', VALID_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLISHABLE_KEY);
    vi.stubEnv('VITE_TOSS_CLIENT_KEY', 'test_sk_ABCDEFGH1234567890');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  };

  it.each(['build', 'serve'] as const)('electron.vite.config.ts (%s)', async (command) => {
    stubTossSecret();

    const { default: config } = await import('../electron.vite.config');
    const run = () => (config as (env: ConfigEnv) => unknown)({ command, mode: 'production' } as ConfigEnv);

    expect(run).toThrow(TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE);
  });

  it.each(['build', 'serve'] as const)('vite.web.config.ts (%s)', async (command) => {
    stubTossSecret();

    const { default: config } = await import('../vite.web.config');
    const run = () => (config as (env: ConfigEnv) => unknown)({ command, mode: 'production' } as ConfigEnv);

    expect(run).toThrow(TOSS_SECRET_KEY_BUILD_ERROR_MESSAGE);
  });

  it('클라이언트 키면 두 설정 모두 정상으로 만든다', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', VALID_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLISHABLE_KEY);
    vi.stubEnv('VITE_TOSS_CLIENT_KEY', CLIENT_KEY);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { default: electronConfig } = await import('../electron.vite.config');
    const { default: webConfig } = await import('../vite.web.config');

    expect(
      (electronConfig as (env: ConfigEnv) => unknown)({ command: 'build', mode: 'production' } as ConfigEnv),
    ).toBeTruthy();
    expect((webConfig as (env: ConfigEnv) => unknown)({ command: 'build', mode: 'production' } as ConfigEnv)).toBeTruthy();
  });
});

describe('CSP — 토스 결제는 웹 정책에만 (F14)', () => {
  it('웹: script-src에 SDK origin, frame-src·connect-src에 토스페이먼츠 도메인', () => {
    const web = buildWebContentSecurityPolicy();

    expect(TOSS_SDK_ORIGIN).toBe('https://js.tosspayments.com');
    expect(TOSS_PAYMENT_SOURCES).toEqual(['https://*.tosspayments.com']);
    expect(readDirective(web, 'script-src')).toEqual(["'self'", TOSS_SDK_ORIGIN]);
    expect(readDirective(web, 'frame-src')).toEqual(TOSS_PAYMENT_SOURCES);
    expect(readDirective(web, 'connect-src')).toContain('https://*.tosspayments.com');
    // 다른 지시문(이미지·폰트·form-action)은 넓히지 않는다
    expect(readDirective(web, 'img-src').join(' ')).not.toContain('toss');
    expect(readDirective(web, 'form-action')).toEqual(["'none'"]);
  });

  it('데스크탑 정책(production·dev)에는 토스 도메인이 없다', () => {
    for (const policy of [
      buildContentSecurityPolicy(),
      buildContentSecurityPolicy([], VALID_URL),
      buildContentSecurityPolicy(['https://localhost:5173', 'wss://localhost:5173']),
    ]) {
      expect(policy).not.toContain('toss');
      expect(policy).not.toContain('frame-src');
    }
  });

  it('Supabase origin을 주어도 토스 도메인은 그대로 한 번만 들어간다', () => {
    const web = buildWebContentSecurityPolicy(VALID_URL);

    expect(readDirective(web, 'connect-src').filter((source) => source.includes('tosspayments'))).toHaveLength(1);
    expect(readDirective(web, 'connect-src').at(-1)).toBe(VALID_URL);
  });
});
