import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import type { AuthPort } from '@renderer/cloud/AuthPort';
import { signOutAccount, startAccount } from '@renderer/cloud/AccountService';
import { getCloudClient } from '@renderer/cloud/CloudClient';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';

/** 웹 결제 방식 (AccountService가 결제 게이트웨이를 만들지 정할 때 읽는다) */
const WEB_CHECKOUT = { mode: BillingCheckoutMode.IN_APP, isReady: false, subscribePageUrl: null };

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
  signOut: vi.fn(async () => {
    throw new Error('인증 클라이언트 오류');
  }),
  clearLocalSession: vi.fn(),
  subscribe: vi.fn(() => () => undefined),
};

vi.mock('@renderer/cloud/SupabaseAuthPort', () => ({ createSupabaseAuthPort: () => fakePort }));

describe('AccountService — 시작이 실패한 상태의 로그아웃', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('시작(start)이 계속 실패해도 로그아웃은 세션을 지우고 로그인 화면으로 돌아간다', async () => {
    vi.stubGlobal('window', {
      hike: { getBillingCheckout: () => WEB_CHECKOUT, getOAuthRedirectUrl: vi.fn(), beginOAuth: vi.fn() },
      location: {
        get href(): string {
          throw new Error('주소를 읽지 못함');
        },
      },
      history: { state: null, replaceState: vi.fn() },
      sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      localStorage: { length: 0, key: () => null, removeItem: () => undefined },
    });
    vi.mocked(getCloudClient).mockResolvedValue({} as Awaited<ReturnType<typeof getCloudClient>>);

    await startAccount();
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);

    await expect(signOutAccount()).resolves.toBeUndefined();

    expect(fakePort.signOut).toHaveBeenCalledTimes(1);
    expect(fakePort.clearLocalSession).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, user: null });
  });
});
