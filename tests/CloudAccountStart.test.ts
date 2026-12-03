import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import type { AuthPort } from '@renderer/cloud/AuthPort';
import { signInWithProvider, startAccount } from '@renderer/cloud/AccountService';
import { getCloudClient } from '@renderer/cloud/CloudClient';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import { flushPromises } from './CloudFakes';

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

const unsubscribe = vi.fn();
const fakePort: AuthPort = {
  getSessionUser: vi.fn(async () => null),
  startOAuth: vi.fn(async () => ({ url: 'https://example.supabase.co/auth/v1/authorize', flowId: null })),
  exchangeCode: vi.fn(),
  signOut: vi.fn(async () => false),
  clearLocalSession: vi.fn(),
  subscribe: vi.fn(() => unsubscribe),
};

vi.mock('@renderer/cloud/SupabaseAuthPort', () => ({ createSupabaseAuthPort: () => fakePort }));

describe('AccountService — 시작 실패 후 재시도', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('세션 확인(start)이 실패하면 로그인 화면으로 안내하고, 다음 호출에서 다시 시작한다', async () => {
    let isFirstRead = true;

    vi.stubGlobal('window', {
      hike: { getBillingCheckout: () => WEB_CHECKOUT, getOAuthRedirectUrl: vi.fn(), beginOAuth: vi.fn(() => new Promise(() => undefined)) },
      location: {
        get href(): string {
          if (isFirstRead) {
            isFirstRead = false;
            throw new Error('주소를 읽지 못함');
          }

          return 'https://app.test/';
        },
      },
      history: { state: null, replaceState: vi.fn() },
      sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    });
    vi.mocked(getCloudClient).mockResolvedValue({} as Awaited<ReturnType<typeof getCloudClient>>);

    await startAccount();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
    expect(unsubscribe).toHaveBeenCalledTimes(1);

    void signInWithProvider(AuthProvider.GOOGLE);
    await flushPromises();

    expect(fakePort.subscribe).toHaveBeenCalledTimes(2);
    expect(fakePort.getSessionUser).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNING_IN);
  });
});
