import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { OAUTH_LOOPBACK_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import type { AccountController } from '@renderer/cloud/AccountController';
import { createAccountController } from '@renderer/cloud/AccountController';
import type { AuthChangeListener, AuthPort } from '@renderer/cloud/AuthPort';
import { createAuthService } from '@renderer/cloud/AuthService';
import { captureBillingReturn, hasSubscribeIntent, takeSubscribeIntent } from '@renderer/cloud/BillingReturn';
import { reportCloudError } from '@renderer/cloud/CloudErrorReporter';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { toggleFavorite } from '@renderer/cloud/FavoriteService';
import { onGuestSignIn } from '@renderer/cloud/GuestSignIn';
import { FAVORITE_LOGIN_REASON, PLAN_LOGIN_REASON, PLUS_LOGIN_REASON } from '@renderer/cloud/LoginReason';
import { ensureFeatureAvailable, openSubscriptionDialog } from '@renderer/cloud/SubscriptionService';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { AccountStatus } from '@renderer/model/AccountStatus';
import type { AccountUser } from '@renderer/model/AccountUser';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';
import { LoadState } from '@renderer/model/LoadState';
import { refreshPlans, saveCurrentPlan } from '@renderer/service/PlanService';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { showToast } from '@renderer/state/ToastStore';
import { shouldShowSessionSplash } from '@renderer/ui/account/AccountGate';
import { nextShellKey } from '@renderer/ui/account/ShellKey';
import { createFakeGateway, createMountainFixture, createPlanFixture, flushPromises, at } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/service/MountainService', () => ({ selectMountain: vi.fn(async () => undefined) }));
vi.mock('@renderer/service/RouteService', () => ({
  analyzeRoute: vi.fn(async () => undefined),
  reattachWaypointsToGraph: vi.fn(),
}));

const USER_A: AccountUser = { id: 'user-a', displayName: '김등산', email: 'a@example.com' };
const USER_B: AccountUser = { id: 'user-b', displayName: null, email: 'b@example.com' };
const DEFAULT_LOGIN_STATE = { isLoginDialogOpen: false, loginReason: null };

const resetAccountStore = (status: AccountStatus = AccountStatus.CHECKING) => {
  useAccountStore.setState({
    status,
    user: null,
    pendingProvider: null,
    isAwaitingBrowser: false,
    errorMessage: null,
    // 세션 확인 중으로 되돌리면 첫 확인 전, 그 밖은 첫 확인을 끝낸 상태 (본 화면이 떠 있음)
    hasCheckedSession: status !== AccountStatus.CHECKING,
    ...DEFAULT_LOGIN_STATE,
  });
};

/** 경로 하나를 그린 상태 (저장 가능) */
const prepareRoute = () => {
  useExploreStore.getState().setMountain(createMountainFixture('m1', '북한산'));
  useRouteStore.setState({
    path: [
      { lng: 127, lat: 37.5, elevation: 100 },
      { lng: 127.01, lat: 37.51, elevation: 200 },
    ],
    analysisState: LoadState.READY,
  });
};

describe('nextShellKey — 본 화면 key', () => {
  it('처음에는 비로그인·로그인 모두 첫 key로 시작한다', () => {
    expect(nextShellKey(null, null)).toEqual({ generation: 0, userId: null });
    expect(nextShellKey(null, USER_A.id)).toEqual({ generation: 0, userId: USER_A.id });
  });

  it('비로그인 → 로그인은 key를 유지한다 (다시 마운트하지 않음)', () => {
    const guest = nextShellKey(null, null);
    const signedIn = nextShellKey(guest, USER_A.id);

    expect(signedIn.generation).toBe(guest.generation);
    expect(signedIn.userId).toBe(USER_A.id);
  });

  it('로그인 → 로그아웃은 key를 바꾼다', () => {
    const signedIn = nextShellKey(null, USER_A.id);
    const signedOut = nextShellKey(signedIn, null);

    expect(signedOut.generation).not.toBe(signedIn.generation);
    expect(signedOut.userId).toBeNull();
  });

  it('계정 A → B 전환은 key를 바꾼다', () => {
    const userA = nextShellKey(null, USER_A.id);
    const userB = nextShellKey(userA, USER_B.id);

    expect(userB.generation).not.toBe(userA.generation);
    expect(userB.userId).toBe(USER_B.id);
  });

  it('같은 계정(또는 계속 비로그인)이면 같은 값을 그대로 돌려준다', () => {
    const userA = nextShellKey(null, USER_A.id);
    const guest = nextShellKey(null, null);

    expect(nextShellKey(userA, USER_A.id)).toBe(userA);
    expect(nextShellKey(guest, null)).toBe(guest);
  });

  it('로그아웃 → 다시 로그인 → 로그아웃해도 매번 직전 key와 다르다', () => {
    const first = nextShellKey(null, USER_A.id);
    const guest = nextShellKey(first, null);
    const again = nextShellKey(guest, USER_A.id);
    const guestAgain = nextShellKey(again, null);

    expect(again.generation).toBe(guest.generation);
    expect(guestAgain.generation).not.toBe(again.generation);
  });
});

describe('앱 게이트 대기 화면 — 첫 세션 확인 뒤에는 다시 보이지 않는다', () => {
  beforeEach(() => {
    resetAccountStore();
    useAccountStore.setState({ hasCheckedSession: false });
  });

  it('첫 세션 확인 중에만 대기 화면', () => {
    const state = useAccountStore.getState();

    expect(shouldShowSessionSplash(state.status, state.hasCheckedSession)).toBe(true);
    expect(shouldShowSessionSplash(AccountStatus.SIGNED_OUT, false)).toBe(false);
  });

  it('시작 실패(로그아웃 + 안내) 뒤 다시 시작해 CHECKING이 되어도 본 화면을 내리지 않는다', () => {
    useAccountStore.getState().setSignedOut('로그인 상태를 확인하지 못했습니다. 다시 로그인해 주세요.');
    useAccountStore.getState().beginChecking();

    const state = useAccountStore.getState();

    expect(state.status).toBe(AccountStatus.CHECKING);
    expect(state.hasCheckedSession).toBe(true);
    expect(shouldShowSessionSplash(state.status, state.hasCheckedSession)).toBe(false);
  });

  it('설정 없음·로그인됨도 첫 확인을 끝낸 것으로 본다', () => {
    useAccountStore.getState().setSignedIn(USER_A);

    expect(useAccountStore.getState().hasCheckedSession).toBe(true);
  });
});

describe('AccountStore — 로그인 창', () => {
  beforeEach(() => {
    resetAccountStore(AccountStatus.SIGNED_OUT);
  });

  it('맥락 안내와 함께 열고 닫는다 (닫으면 안내를 지운다)', () => {
    useAccountStore.getState().openLoginDialog(PLAN_LOGIN_REASON);

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: PLAN_LOGIN_REASON });

    useAccountStore.getState().closeLoginDialog();

    expect(useAccountStore.getState()).toMatchObject(DEFAULT_LOGIN_STATE);
  });

  it('맥락 안내 없이 열면 안내는 null이다', () => {
    useAccountStore.getState().openLoginDialog(PLAN_LOGIN_REASON);
    useAccountStore.getState().closeLoginDialog();
    useAccountStore.getState().openLoginDialog();

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: null });
  });

  it('로그인에 성공하면 창을 자동으로 닫는다', () => {
    useAccountStore.getState().openLoginDialog(FAVORITE_LOGIN_REASON);
    useAccountStore.getState().beginSigningIn(AuthProvider.GOOGLE);
    useAccountStore.getState().setSignedIn(USER_A);

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, ...DEFAULT_LOGIN_STATE });
  });

  it('로그인된 상태에서는 열지 않는다', () => {
    useAccountStore.getState().setSignedIn(USER_A);
    useAccountStore.getState().openLoginDialog(PLAN_LOGIN_REASON);

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(false);
  });

  it('안내 문구와 함께 로그아웃 상태가 되면 창을 열고, 문구가 없으면 열지 않는다', () => {
    useAccountStore.getState().setSignedOut(null);

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(false);

    useAccountStore.getState().setSignedOut('로그인이 만료되었습니다.');

    expect(useAccountStore.getState()).toMatchObject({
      isLoginDialogOpen: true,
      loginReason: null,
      errorMessage: '로그인이 만료되었습니다.',
    });
  });

  it('창이 열린 채 로그인이 실패하면 맥락 안내를 유지한다', () => {
    useAccountStore.getState().openLoginDialog(PLUS_LOGIN_REASON);
    useAccountStore.getState().beginSigningIn(AuthProvider.KAKAO);
    useAccountStore.getState().setSignedOut('로그인하지 못했습니다.');

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: PLUS_LOGIN_REASON });
  });
});

describe('로그인이 필요한 기능 — 비로그인이면 로그인 창', () => {
  beforeEach(() => {
    resetUserData();
    setActiveCloudSession(null);
    resetAccountStore(AccountStatus.SIGNED_OUT);
    vi.mocked(showToast).mockClear();
  });

  afterEach(() => {
    setActiveCloudSession(null);
    resetUserData();
  });

  it('계획 저장은 토스트 대신 로그인 창을 맥락 안내와 함께 연다', async () => {
    prepareRoute();

    await saveCurrentPlan();

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: PLAN_LOGIN_REASON });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('즐겨찾기 별은 로그인 창을 연다 (목록은 바뀌지 않는다)', async () => {
    await toggleFavorite(createMountainFixture('a'));

    expect(useAccountStore.getState()).toMatchObject({
      isLoginDialogOpen: true,
      loginReason: FAVORITE_LOGIN_REASON,
    });
    expect(useFavoriteStore.getState().favorites).toEqual([]);
  });

  it('즐겨찾기할 수 없는 산(GPX 임시 산)은 로그인 창도 열지 않는다', async () => {
    await toggleFavorite(createMountainFixture('gpx-1'));

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(false);
  });

  it('Plus 기능 검사는 구독 화면 대신 로그인 창을 열고 false', () => {
    expect(ensureFeatureAvailable(PaidFeature.FLYTHROUGH)).toBe(false);
    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: PLUS_LOGIN_REASON });
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
  });

  it('구독 화면 열기는 구독 화면 대신 로그인 창을 연다', () => {
    openSubscriptionDialog();

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: PLUS_LOGIN_REASON });
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
  });

  it('로그인 상태에서는 로그인 창을 열지 않고 기존대로 동작한다', async () => {
    const fake = createFakeGateway();

    setActiveCloudSession(createCloudSession(USER_A.id, fake.gateway));
    useAccountStore.getState().setSignedIn(USER_A);

    openSubscriptionDialog();
    await toggleFavorite(createMountainFixture('a'));

    expect(useAccountStore.getState().isLoginDialogOpen).toBe(false);
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
    expect(useFavoriteStore.getState().favorites.map((mountain) => mountain.id)).toEqual(['a']);
  });
});

/** 세션 저장·알림만 흉내 내는 가짜 AuthPort (교환은 바로 user를 돌려준다) */
const createFakeAuthPort = (overrides: Partial<AuthPort> = {}) => {
  let listener: AuthChangeListener | null = null;

  const port: AuthPort = {
    getSessionUser: vi.fn(async () => null),
    startOAuth: vi.fn(async () => ({ url: 'https://example.supabase.co/auth/v1/authorize', flowId: 'flow-1' })),
    exchangeCode: vi.fn(async () => USER_A),
    signOut: vi.fn(async () => false),
    clearLocalSession: vi.fn(),
    subscribe: vi.fn((next: AuthChangeListener) => {
      listener = next;

      return () => {
        listener = null;
      };
    }),
    ...overrides,
  };

  return {
    port,
    emit: (kind: AuthChangeKind, user: AccountUser | null) => listener?.(kind, user),
  };
};

describe('AccountController — 지연 로그인', () => {
  let controller: AccountController | null = null;
  let guestSignIn = vi.fn();
  let removeGuestSignIn: (() => void) | null = null;

  const startController = async (
    port: AuthPort,
    gateway = createFakeGateway(),
    beginOAuth: () => Promise<string | null> = async () => `${OAUTH_LOOPBACK_REDIRECT_URL}?code=secret-code-123`,
  ) => {
    const service = createAuthService({
      auth: port,
      oauth: { getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL), beginOAuth: vi.fn(beginOAuth) },
      getCurrentUrl: () => 'file:///app/index.html',
      replaceUrl: vi.fn(),
    });

    controller = createAccountController({ authService: service, subscribeAuth: port.subscribe, gateway: gateway.gateway });
    await controller.start();
    await flushPromises();

    return gateway;
  };

  beforeEach(() => {
    resetAccountStore();
    resetUserData();
    takeSubscribeIntent();
    guestSignIn = vi.fn();
    removeGuestSignIn = onGuestSignIn(guestSignIn);
  });

  afterEach(async () => {
    await controller?.signOut();
    controller = null;
    setActiveCloudSession(null);
    removeGuestSignIn?.();
    removeGuestSignIn = null;
    takeSubscribeIntent();
  });

  it('인증 만료로 비로그인이 되면 안내와 함께 로그인 창을 연다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(port);
    reportCloudError(new CloudRequestError(CloudErrorKind.AUTH_EXPIRED));
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(useAccountStore.getState().isLoginDialogOpen).toBe(true);
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
  });

  it('인증 만료 때 구독 화면이 열려 있었으면 닫고 로그인 창만 연다 (두 창이 함께 열리지 않는다)', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(port);
    openSubscriptionDialog();

    expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);

    reportCloudError(new CloudRequestError(CloudErrorKind.AUTH_EXPIRED));
    await flushPromises();

    expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
    expect(useAccountStore.getState().isLoginDialogOpen).toBe(true);
  });

  it('다른 탭 로그아웃이면 안내와 함께 로그인 창을 연다', async () => {
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(fakeAuth.port);
    fakeAuth.emit(AuthChangeKind.SIGNED_OUT, null);
    await flushPromises();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, isLoginDialogOpen: true });
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
  });

  it('명시적으로 로그아웃하면 로그인 창을 열지 않는다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(port);
    await controller?.signOut();

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: null,
      isLoginDialogOpen: false,
    });
  });

  it('세션 없이 시작하면 로그인 창을 열지 않는다', async () => {
    const { port } = createFakeAuthPort();

    await startController(port);

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, isLoginDialogOpen: false });
  });

  it('세션 확인 오류 문구가 있으면 그 문구와 함께 로그인 창을 연다', async () => {
    const { port } = createFakeAuthPort({
      getSessionUser: vi.fn(async () => {
        throw new CloudRequestError(CloudErrorKind.NETWORK);
      }),
    });

    await startController(port);

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(useAccountStore.getState().isLoginDialogOpen).toBe(true);
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
  });

  it('`?subscribe=1`로 비로그인 시작하면 Plus 안내와 함께 로그인 창을 열고, 표지는 남겨 로그인 뒤 구독 화면을 연다', async () => {
    captureBillingReturn({
      getCurrentUrl: () => 'https://ridgeline.example/?subscribe=1',
      replaceUrl: vi.fn(),
      intentStorage: null,
    });

    const { port } = createFakeAuthPort();

    await startController(port);

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: PLUS_LOGIN_REASON });
    expect(hasSubscribeIntent()).toBe(true);

    await controller?.signIn(AuthProvider.GOOGLE);
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_IN);
    expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
    expect(hasSubscribeIntent()).toBe(false);
  });

  it('`?subscribe=1`이어도 다른 안내 문구(세션 확인 오류)가 있으면 그 문구를 쓴다', async () => {
    captureBillingReturn({
      getCurrentUrl: () => 'https://ridgeline.example/?subscribe=1',
      replaceUrl: vi.fn(),
      intentStorage: null,
    });

    const { port } = createFakeAuthPort({
      getSessionUser: vi.fn(async () => {
        throw new CloudRequestError(CloudErrorKind.NETWORK);
      }),
    });

    await startController(port);

    expect(useAccountStore.getState()).toMatchObject({ isLoginDialogOpen: true, loginReason: null });
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
  });

  it('비로그인 → 로그인이 되면 알림을 보내고, 등록된 처리가 계획 목록을 다시 불러온다', async () => {
    const { port } = createFakeAuthPort();
    const fake = createFakeGateway();

    removeGuestSignIn?.();
    removeGuestSignIn = onGuestSignIn(() => {
      guestSignIn();
      void refreshPlans();
    });
    fake.setRows(CloudTable.PLANS, [{ id: 'p1', data: createPlanFixture('p1', at(1)), updated_at: at(1) }]);
    await startController(port, fake);

    expect(usePlanStore.getState().listState).toBe(LoadState.IDLE);

    useAccountStore.getState().openLoginDialog(PLAN_LOGIN_REASON);
    await controller?.signIn(AuthProvider.GOOGLE);
    await flushPromises();

    expect(guestSignIn).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, isLoginDialogOpen: false });
    expect(usePlanStore.getState().listState).toBe(LoadState.READY);
    expect(usePlanStore.getState().plans.map((plan) => plan.id)).toEqual(['p1']);
  });

  it('세션을 복원해 시작할 때는 알리지 않는다 (본 화면 마운트가 불러온다)', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });
    const fake = createFakeGateway();

    await startController(port, fake);

    expect(guestSignIn).not.toHaveBeenCalled();
    expect(fake.operationsOf(CloudTable.PLANS)).toEqual([]);
  });

  it('로그아웃한 뒤 다시 로그인해도 알린다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(port);
    await controller?.signOut();
    await controller?.signIn(AuthProvider.GOOGLE);
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_IN);
    expect(guestSignIn).toHaveBeenCalledTimes(1);
  });

  it('비로그인 상태에서 다른 탭의 로그인 알림을 받아도 알린다', async () => {
    const fakeAuth = createFakeAuthPort();

    await startController(fakeAuth.port);
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    await flushPromises();

    expect(useAccountStore.getState().user).toEqual(USER_B);
    expect(guestSignIn).toHaveBeenCalledTimes(1);
  });

  it('계정 A → B 전환은 알리지 않는다 (본 화면을 새로 마운트한다)', async () => {
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(fakeAuth.port);
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    await flushPromises();

    expect(useAccountStore.getState().user).toEqual(USER_B);
    expect(guestSignIn).not.toHaveBeenCalled();
  });
});
