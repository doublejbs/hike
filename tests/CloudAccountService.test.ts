import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import type { AuthPort } from '@renderer/cloud/AuthPort';
import { signInWithProvider, startAccount } from '@renderer/cloud/AccountService';
import { getCloudClient } from '@renderer/cloud/CloudClient';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import { flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/cloud/CloudEnv', () => ({
  CLOUD_CONFIG_RESULT: {
    ok: true,
    config: { origin: 'https://example.supabase.co', anonKey: 'sb_publishable_test_key_123', providers: [] },
  },
}));
vi.mock('@renderer/cloud/CloudClient', () => ({ getCloudClient: vi.fn() }));
vi.mock('@renderer/cloud/SupabaseGateway', () => ({
  createSupabaseGateway: () => ({
    selectRows: async () => [],
    upsertRows: async () => undefined,
    deleteRows: async () => undefined,
  }),
}));

const fakePort: AuthPort = {
  getSessionUser: vi.fn(async () => null),
  startOAuth: vi.fn(async () => ({ url: 'https://example.supabase.co/auth/v1/authorize', flowId: null })),
  exchangeCode: vi.fn(),
  signOut: vi.fn(async () => false),
  clearLocalSession: vi.fn(),
  subscribe: vi.fn(() => () => undefined),
};

vi.mock('@renderer/cloud/SupabaseAuthPort', () => ({ createSupabaseAuthPort: () => fakePort }));

describe('AccountService — 조립', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('첫 시작에서 클라이언트 생성이 실패해도, 재시도로 만든 컨트롤러는 인증 구독을 시작한다', async () => {
    vi.stubGlobal('window', {
      hike: { getOAuthRedirectUrl: vi.fn(), beginOAuth: vi.fn(() => new Promise(() => undefined)) },
      location: { href: 'https://app.test/' },
      history: { state: null, replaceState: vi.fn() },
      sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
    vi.mocked(getCloudClient)
      .mockRejectedValueOnce(new Error('청크 로드 실패'))
      .mockResolvedValue({} as Awaited<ReturnType<typeof getCloudClient>>);

    await startAccount();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(fakePort.subscribe).not.toHaveBeenCalled();

    void signInWithProvider(AuthProvider.GOOGLE);
    await flushPromises();

    expect(fakePort.subscribe).toHaveBeenCalledTimes(1);
    expect(fakePort.getSessionUser).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNING_IN);
  });
});
