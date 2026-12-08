import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import { OAUTH_LOOPBACK_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import type { AuthPort } from '@renderer/cloud/AuthPort';
import { AccountStatus } from '@renderer/model/AccountStatus';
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
vi.mock('@renderer/cloud/CloudClient', () => ({ getCloudClient: vi.fn(async () => ({})) }));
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

/** AccountService·스토어를 테스트마다 새 모듈로 불러온다 (컨트롤러 캐시가 테스트 사이에 남지 않게) */
const loadModules = async () => {
  vi.resetModules();

  const service = await import('@renderer/cloud/AccountService');
  const { useAccountStore } = await import('@renderer/state/AccountStore');
  const { getCloudClient } = await import('@renderer/cloud/CloudClient');
  const { captureBillingReturn, hasSubscribeIntent } = await import('@renderer/cloud/BillingReturn');
  const { shouldShowSessionSplash } = await import('@renderer/ui/account/AccountGate');
  const { onGuestSignIn } = await import('@renderer/cloud/GuestSignIn');

  return {
    service,
    useAccountStore,
    getCloudClient,
    captureBillingReturn,
    hasSubscribeIntent,
    shouldShowSessionSplash,
    onGuestSignIn,
  };
};

/** 주소를 처음 한 번 읽지 못하게 해 시작(start)을 실패시킬 수 있는 window */
const stubWindow = (isFirstReadFailing: boolean) => {
  let isFirstRead = true;

  vi.stubGlobal('window', {
    hike: {
      getBillingCheckout: () => WEB_CHECKOUT,
      getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL),
      // 브라우저 대기가 끝나지 않는다 (로그인 중 상태를 유지)
      beginOAuth: vi.fn(() => new Promise(() => undefined)),
    },
    location: {
      get href(): string {
        if (isFirstReadFailing && isFirstRead) {
          isFirstRead = false;
          throw new Error('주소를 읽지 못함');
        }

        return 'https://app.test/';
      },
    },
    history: { state: null, replaceState: vi.fn() },
    sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  });
};

describe('AccountService — 로그인 창 닫기·다시 시작', () => {
  beforeEach(() => {
    vi.mocked(fakePort.subscribe).mockClear();
    vi.mocked(fakePort.startOAuth).mockClear();
    vi.mocked(fakePort.getSessionUser).mockReset();
    vi.mocked(fakePort.getSessionUser).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('로그인 중이 아니면 컨트롤러를 만들지 않고 창만 닫으며 구독 표지를 버린다', async () => {
    stubWindow(false);

    const { service, useAccountStore, getCloudClient, captureBillingReturn, hasSubscribeIntent } = await loadModules();

    captureBillingReturn({ getCurrentUrl: () => 'https://app.test/?subscribe=1', replaceUrl: vi.fn(), intentStorage: null });
    useAccountStore.getState().setSignedOut(null);
    useAccountStore.getState().openLoginDialog();
    service.dismissLoginDialog();

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(false);
    expect(hasSubscribeIntent()).toBe(false);
    expect(getCloudClient).not.toHaveBeenCalled();
  });

  it('시작 실패 뒤 로그인 버튼으로 다시 시작해도(CHECKING) 대기 화면으로 바뀌지 않고 로그인 창도 닫히지 않는다', async () => {
    stubWindow(true);

    const { service, useAccountStore, shouldShowSessionSplash } = await loadModules();

    await service.startAccount();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, isLoginDialogOpen: true });

    const pending = service.signInWithProvider(AuthProvider.GOOGLE);
    const statuses: boolean[] = [];

    // 다시 시작하는 동안 게이트가 보는 값을 기록한다
    const unsubscribe = useAccountStore.subscribe((state) => {
      statuses.push(shouldShowSessionSplash(state.status, state.hasCheckedSession));
    });

    await flushPromises();
    unsubscribe();
    void pending;

    expect(statuses).not.toContain(true);
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNING_IN, isLoginDialogOpen: true });
  });

  it('로그인 중에 창을 닫으면 기다리지 않고 바로 취소해 비로그인 상태로 돌아간다', async () => {
    stubWindow(false);

    const { service, useAccountStore } = await loadModules();

    await service.startAccount();
    useAccountStore.getState().openLoginDialog();
    void service.signInWithProvider(AuthProvider.GOOGLE);
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNING_IN);

    service.dismissLoginDialog();

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: null,
      isLoginDialogOpen: false,
    });
  });

  it('시작 실패 뒤 다시 시작해 저장된 세션을 복원하면 비로그인 → 로그인으로 알린다 (본 화면이 이미 떠 있다)', async () => {
    stubWindow(true);

    const { service, useAccountStore, onGuestSignIn } = await loadModules();
    const guestSignIn = vi.fn();
    const removeGuestSignIn = onGuestSignIn(guestSignIn);

    await service.startAccount();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, hasCheckedSession: true });

    vi.mocked(fakePort.getSessionUser).mockResolvedValue({ id: 'user-a', displayName: '김등산', email: 'a@example.com' });
    await service.signInWithProvider(AuthProvider.GOOGLE);
    await flushPromises();
    removeGuestSignIn();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_IN);
    expect(guestSignIn).toHaveBeenCalledTimes(1);
  });

  it('다시 시작을 기다리는 사이 로그인 창을 닫으면 로그인을 시작하지 않는다 (브라우저를 열지 않는다)', async () => {
    stubWindow(true);

    const { service, useAccountStore } = await loadModules();

    await service.startAccount();

    const pending = service.signInWithProvider(AuthProvider.GOOGLE);

    service.dismissLoginDialog();
    await pending;
    await flushPromises();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, isLoginDialogOpen: false });
    expect(fakePort.startOAuth).not.toHaveBeenCalled();
  });
});
