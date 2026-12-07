import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@shared/cloud/AuthProvider';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { OAUTH_LOOPBACK_REDIRECT_URL, OAUTH_MOBILE_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import type { AccountController } from '@renderer/cloud/AccountController';
import { createAccountController } from '@renderer/cloud/AccountController';
import { toAccountUser } from '@renderer/cloud/AccountUserMapper';
import type { AuthPort } from '@renderer/cloud/AuthPort';
import {
  SIGN_IN_CONFLICT_MESSAGE,
  SIGN_IN_SETTLE_TIMEOUT_MS,
  createAuthService,
} from '@renderer/cloud/AuthService';
import { reportCloudError } from '@renderer/cloud/CloudErrorReporter';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { getActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';
import type { AccountUser } from '@renderer/model/AccountUser';
import { LayerId } from '@renderer/model/LayerId';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { SignInOutcome } from '@renderer/model/SignInOutcome';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRecentStore } from '@renderer/state/RecentStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { at, createFakeGateway, createMountainFixture, createPlanFixture, flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const SUPABASE_ORIGIN = 'https://example.supabase.co';
const AUTHORIZE_URL = `${SUPABASE_ORIGIN}/auth/v1/authorize?provider=google`;
const USER_A: AccountUser = { id: 'user-a', displayName: '김등산', email: 'a@example.com' };
const USER_B: AccountUser = { id: 'user-b', displayName: null, email: 'b@example.com' };
const SECRET_CODE = 'secret-code-123';

const resetAccountStore = () => {
  useAccountStore.setState({
    status: AccountStatus.CHECKING,
    user: null,
    pendingProvider: null,
    isAwaitingBrowser: false,
    errorMessage: null,
  });
};

type AuthListener = (kind: AuthChangeKind, user: AccountUser | null) => void;

/**
 * 가짜 AuthPort. supabase-js(auth-js 2.120)처럼 PKCE verifier와 저장된 세션을 흉내 낸다:
 * - startOAuth는 흐름마다 verifier를 남기고, 교환은 시작할 때 그 verifier를 꺼내 쓴다.
 * - 로그아웃(signOut·clearLocalSession)은 저장된 세션과 진행 중인 흐름의 verifier를 모두 지운다(_removeSession → removeAllPKCEVerifiers).
 *   그 뒤 그 흐름의 교환은 "verifier 없음"으로 실패한다.
 * - 성공한 교환은 세션을 저장한다 (storedUserId).
 * overrides로 바꾼 startOAuth·exchangeCode·signOut도 이 흉내 안에서 불린다.
 */
const createFakeAuthPort = (overrides: Partial<AuthPort> = {}) => {
  let listener: AuthListener | null = null;
  let flowCount = 0;
  let storedUserId: string | null = null;
  /** 로그아웃되지 않은(교환을 기다리는) 흐름 id */
  const activeFlowIds = new Set<string>();
  /** 로그아웃으로 verifier가 지워진 흐름 id */
  const removedFlowIds = new Set<string>();

  const removeSession = (): void => {
    storedUserId = null;

    for (const flowId of activeFlowIds) {
      removedFlowIds.add(flowId);
    }

    activeFlowIds.clear();
  };

  const startOAuthImpl =
    overrides.startOAuth ??
    (async () => {
      flowCount += 1;

      return { url: AUTHORIZE_URL, flowId: `flow-${flowCount}` };
    });
  const exchangeCodeImpl = overrides.exchangeCode ?? (async () => USER_A);
  const signOutImpl = overrides.signOut ?? (async () => false);
  const clearLocalSessionImpl = overrides.clearLocalSession ?? (() => undefined);

  const port: AuthPort = {
    getSessionUser: vi.fn(async () => null),
    subscribe: vi.fn((next: AuthListener) => {
      listener = next;

      return () => {
        listener = null;
      };
    }),
    ...overrides,
    startOAuth: vi.fn(async (provider, redirectTo) => {
      const start = await startOAuthImpl(provider, redirectTo);

      if (start.flowId !== null) {
        activeFlowIds.add(start.flowId);
        removedFlowIds.delete(start.flowId);
      }

      return start;
    }),
    exchangeCode: vi.fn(async (code, flowId) => {
      if (flowId !== null && removedFlowIds.has(flowId)) {
        throw new Error('invalid flow state, no valid flow state found');
      }

      if (flowId !== null) {
        activeFlowIds.delete(flowId);
      }

      const user = await exchangeCodeImpl(code, flowId);

      storedUserId = user.id;

      return user;
    }),
    signOut: vi.fn(async () => {
      const isClearedDirectly = await signOutImpl();

      removeSession();

      return isClearedDirectly;
    }),
    clearLocalSession: vi.fn(() => {
      clearLocalSessionImpl();
      removeSession();
    }),
  };

  return {
    port,
    emit: (kind: AuthChangeKind, user: AccountUser | null) => listener?.(kind, user),
    /** 이 기기에 저장된 세션의 사용자 id (없으면 null) */
    getStoredUserId: () => storedUserId,
  };
};

const createOAuthPlatform = (callbackUrl: string | null, redirectUrl = OAUTH_LOOPBACK_REDIRECT_URL) => ({
  getOAuthRedirectUrl: vi.fn(async () => redirectUrl),
  beginOAuth: vi.fn(async () => callbackUrl),
});

const createMemoryStorage = () => {
  const values = new Map<string, string>();

  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
};

const createService = (
  port: AuthPort,
  oauth = createOAuthPlatform(`${OAUTH_LOOPBACK_REDIRECT_URL}?code=${SECRET_CODE}`),
  currentUrl = 'file:///app/index.html',
  flowStorage: ReturnType<typeof createMemoryStorage> | null = null,
) => {
  const replaceUrl = vi.fn();
  const service = createAuthService({
    auth: port,
    oauth,
    getCurrentUrl: () => currentUrl,
    replaceUrl,
    flowStorage,
  });

  return { service, oauth, replaceUrl };
};

const CALLBACK_URL = `${OAUTH_LOOPBACK_REDIRECT_URL}?code=${SECRET_CODE}`;

/** 데스크탑 브라우저 대기: hold() 뒤의 beginOAuth는 release(콜백 URL)까지 끝나지 않는다. 그 전에는 바로 code를 돌려준다 */
const createHeldBrowser = () => {
  let isHolding = false;
  let resolveHeld: ((url: string | null) => void) | null = null;
  const oauth = {
    getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL),
    beginOAuth: vi.fn(async () => {
      if (!isHolding) {
        return CALLBACK_URL;
      }

      return new Promise<string | null>((resolve) => {
        resolveHeld = resolve;
      });
    }),
  };

  return {
    oauth,
    hold: () => {
      isHolding = true;
    },
    release: (url: string | null) => {
      isHolding = false;
      resolveHeld?.(url);
      resolveHeld = null;
    },
  };
};

/** 정해 둔 때에 끝나는 교환 */
const createDeferredUser = () => {
  let resolve: (user: AccountUser) => void = () => undefined;
  const promise = new Promise<AccountUser>((done) => {
    resolve = done;
  });

  return { promise, resolve };
};

describe('AccountStore 전이', () => {
  beforeEach(resetAccountStore);

  it('확인 중 → 로그아웃 → 로그인 중 → 로그인됨 → 로그아웃', () => {
    const store = useAccountStore.getState();

    expect(store.status).toBe(AccountStatus.CHECKING);
    expect(store.beginSigningIn(AuthProvider.GOOGLE)).toBe(false);

    store.setSignedOut();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(store.beginSigningIn(AuthProvider.KAKAO)).toBe(true);
    expect(store.beginSigningIn(AuthProvider.GOOGLE)).toBe(false);
    expect(useAccountStore.getState().pendingProvider).toBe(AuthProvider.KAKAO);

    store.setAwaitingBrowser(true);

    expect(useAccountStore.getState().isAwaitingBrowser).toBe(true);

    store.setSignedIn(USER_A);

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_IN,
      user: USER_A,
      pendingProvider: null,
      isAwaitingBrowser: false,
    });

    store.setSignedOut('로그인이 만료되었습니다.');

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      user: null,
      errorMessage: '로그인이 만료되었습니다.',
    });
  });

  it('로그인 중이 아닐 때 브라우저 대기 표시는 바꾸지 않는다', () => {
    useAccountStore.getState().setSignedOut();
    useAccountStore.getState().setAwaitingBrowser(true);

    expect(useAccountStore.getState().isAwaitingBrowser).toBe(false);
  });

  it('설정 없음은 끝 상태라 다른 전이를 무시한다', () => {
    const store = useAccountStore.getState();

    store.markUnconfigured();
    store.setSignedOut();
    store.setSignedIn(USER_A);
    store.beginChecking();

    expect(useAccountStore.getState().status).toBe(AccountStatus.UNCONFIGURED);
    expect(useAccountStore.getState().user).toBeNull();
  });
});

describe('AccountUserMapper', () => {
  it('메타데이터의 이름 후보를 순서대로 고르고, 문자열이 아니거나 비면 건너뛴다', () => {
    expect(
      toAccountUser({ id: 'u', email: 'u@x.com', user_metadata: { full_name: ' 홍길동 ', name: '길동' } }),
    ).toEqual({
      id: 'u',
      displayName: '홍길동',
      email: 'u@x.com',
    });
    expect(
      toAccountUser({ id: 'u', user_metadata: { full_name: 3, name: '  ', nickname: '산사람' } }).displayName,
    ).toBe('산사람');
    expect(toAccountUser({ id: 'u', email: '', user_metadata: null })).toEqual({
      id: 'u',
      displayName: null,
      email: null,
    });
  });
});

describe('AuthService — 데스크탑(루프백) 로그인', () => {
  it('인가 URL을 받아 브라우저로 열고, 돌아온 code를 같은 흐름 id로 세션 교환한다', async () => {
    const { port } = createFakeAuthPort();
    const { service, oauth } = createService(port);
    const onProgress = vi.fn();

    const result = await service.signIn(AuthProvider.GOOGLE, onProgress);

    expect(port.startOAuth).toHaveBeenCalledWith(AuthProvider.GOOGLE, OAUTH_LOOPBACK_REDIRECT_URL);
    expect(oauth.beginOAuth).toHaveBeenCalledWith(AUTHORIZE_URL);
    expect(port.exchangeCode).toHaveBeenCalledWith(SECRET_CODE, 'flow-1');
    expect(onProgress).toHaveBeenCalledWith({ isAwaitingBrowser: true });
    expect(result).toEqual({ outcome: SignInOutcome.SIGNED_IN, user: USER_A });
  });

  it('웹(redirect URL이 루프백이 아님)은 브라우저 대기로 표시하지 않는다', async () => {
    const { port } = createFakeAuthPort();
    const oauth = createOAuthPlatform(`https://app.test/?code=${SECRET_CODE}`, 'https://app.test/');
    const { service } = createService(port, oauth);
    const onProgress = vi.fn();

    await service.signIn(AuthProvider.GOOGLE, onProgress);

    expect(onProgress).toHaveBeenCalledWith({ isAwaitingBrowser: false });
  });

  it('beginOAuth가 null(시간 초과)이면 취소로 처리하고 시간 초과 안내를 돌려준다', async () => {
    const { port } = createFakeAuthPort();
    const { service } = createService(port, createOAuthPlatform(null));

    const result = await service.signIn(AuthProvider.GOOGLE);

    expect(result).toEqual({
      outcome: SignInOutcome.CANCELLED,
      message: '로그인이 제한 시간 안에 끝나지 않았습니다. 다시 시도해 주세요.',
    });
    expect(port.exchangeCode).not.toHaveBeenCalled();
  });

  it('모바일 딥링크에서 beginOAuth가 null(시트 닫기·시간 초과)이면 안내 없이 취소로 처리한다', async () => {
    const { port } = createFakeAuthPort();
    const { service } = createService(port, createOAuthPlatform(null, OAUTH_MOBILE_REDIRECT_URL));

    const result = await service.signIn(AuthProvider.GOOGLE);

    expect(result).toEqual({ outcome: SignInOutcome.CANCELLED, message: null });
    expect(port.exchangeCode).not.toHaveBeenCalled();
  });

  it('대기 중에 취소하면 늦게 온 콜백을 교환하지 않는다', async () => {
    const { port } = createFakeAuthPort();
    let resolveCallback: (url: string | null) => void = () => undefined;
    const oauth = {
      getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL),
      beginOAuth: vi.fn(
        () =>
          new Promise<string | null>((resolve) => {
            resolveCallback = resolve;
          }),
      ),
    };
    const { service } = createService(port, oauth);
    const pending = service.signIn(AuthProvider.KAKAO);

    await flushPromises();
    service.cancelSignIn();
    resolveCallback(`${OAUTH_LOOPBACK_REDIRECT_URL}?code=${SECRET_CODE}`);

    expect((await pending).outcome).toBe(SignInOutcome.SUPERSEDED);
    expect(port.exchangeCode).not.toHaveBeenCalled();
  });

  it('콜백에 오류가 있으면 교환하지 않고 한글 안내를 돌려준다', async () => {
    const { port } = createFakeAuthPort();
    const { service } = createService(
      port,
      createOAuthPlatform(
        `${OAUTH_LOOPBACK_REDIRECT_URL}?error=access_denied&error_description=User%20denied`,
      ),
    );

    const result = await service.signIn(AuthProvider.GOOGLE);

    expect(result.outcome).toBe(SignInOutcome.FAILED);
    expect(result.outcome === SignInOutcome.FAILED ? result.message : '').toMatch(/[가-힣]/);
    expect(JSON.stringify(result)).not.toContain('User denied');
    expect(port.exchangeCode).not.toHaveBeenCalled();
  });

  it('세션 교환에 실패하면 원문·code 없이 한글 오류를 돌려준다', async () => {
    const { port } = createFakeAuthPort({
      exchangeCode: vi.fn(async () => {
        throw new CloudRequestError(CloudErrorKind.NETWORK);
      }),
    });
    const { service } = createService(port);

    const result = await service.signIn(AuthProvider.GOOGLE);

    expect(result.outcome).toBe(SignInOutcome.FAILED);
    expect(result.outcome === SignInOutcome.FAILED ? result.message : '').toContain('네트워크');
    expect(JSON.stringify(result)).not.toContain(SECRET_CODE);
  });

  it('알 수 없는 교환 실패는 일반 안내로 바꾼다', async () => {
    const { port } = createFakeAuthPort({
      exchangeCode: vi.fn(async () => {
        throw new Error('invalid flow state, no valid flow state found');
      }),
    });
    const { service } = createService(port);

    const result = await service.signIn(AuthProvider.GOOGLE);

    expect(result).toEqual({
      outcome: SignInOutcome.FAILED,
      message: '로그인을 마치지 못했습니다. 다시 시도해 주세요.',
    });
  });

  it('beginOAuth가 한글 오류로 reject 하면 그 문구를 보여준다', async () => {
    const { port } = createFakeAuthPort();
    const oauth = {
      getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL),
      beginOAuth: vi.fn(async () => {
        throw new Error('로그인 수신 포트(47821)를 열 수 없습니다.');
      }),
    };
    const { service } = createService(port, oauth);

    expect(await service.signIn(AuthProvider.GOOGLE)).toEqual({
      outcome: SignInOutcome.FAILED,
      message: '로그인 수신 포트(47821)를 열 수 없습니다.',
    });
  });
});

describe('AuthService — 세션 복원·웹 콜백', () => {
  it('웹 콜백의 code를 교환하고 주소에서 OAuth 쿼리를 지운다', async () => {
    const { port } = createFakeAuthPort();
    const { service, replaceUrl } = createService(
      port,
      undefined,
      `https://app.test/path/?code=${SECRET_CODE}&state=s&keep=1`,
    );

    const result = await service.restoreSession();

    expect(port.exchangeCode).toHaveBeenCalledWith(SECRET_CODE, null);
    expect(replaceUrl).toHaveBeenCalledWith('https://app.test/path/?keep=1');
    expect(result).toEqual({ user: USER_A, errorMessage: null });
  });

  it('웹 콜백 오류는 교환하지 않고 주소를 지운 뒤 한글 안내를 돌려준다', async () => {
    const { port } = createFakeAuthPort();
    const { service, replaceUrl } = createService(
      port,
      undefined,
      'https://app.test/?error=server_error&error_description=Database%20error',
    );

    const result = await service.restoreSession();

    expect(port.exchangeCode).not.toHaveBeenCalled();
    expect(replaceUrl).toHaveBeenCalledWith('https://app.test/');
    expect(result.user).toBeNull();
    expect(result.errorMessage).toMatch(/[가-힣]/);
    expect(result.errorMessage).not.toContain('Database');
  });

  it('웹은 이동 전에 흐름 id를 탭 저장소(sessionStorage)에 남기고, 돌아와 교환할 때 넘긴 뒤 지운다', async () => {
    const storage = createMemoryStorage();
    const { port } = createFakeAuthPort({
      startOAuth: vi.fn(async () => ({ url: AUTHORIZE_URL, flowId: 'flow-web' })),
    });
    const leavingPage = createService(
      port,
      {
        getOAuthRedirectUrl: vi.fn(async () => 'https://app.test/'),
        beginOAuth: vi.fn(() => new Promise<string | null>(() => undefined)),
      },
      'https://app.test/',
      storage,
    );

    void leavingPage.service.signIn(AuthProvider.GOOGLE);
    await flushPromises();

    expect([...storage.values.values()]).toEqual(['flow-web']);

    const returnedPage = createService(port, undefined, `https://app.test/?code=${SECRET_CODE}`, storage);

    await returnedPage.service.restoreSession();

    expect(port.exchangeCode).toHaveBeenCalledWith(SECRET_CODE, 'flow-web');
    expect(storage.values.size).toBe(0);
  });

  it('데스크탑(루프백)은 흐름 id를 탭 저장소에 남기지 않는다', async () => {
    const storage = createMemoryStorage();
    const { port } = createFakeAuthPort();
    const { service } = createService(port, undefined, 'file:///app/index.html', storage);

    await service.signIn(AuthProvider.GOOGLE);

    expect(storage.values.size).toBe(0);
  });

  it('모바일(딥링크 redirect)은 앱으로 돌아오는 로그인 — 흐름 id를 남기지 않고 브라우저 대기로 표시한다', async () => {
    const storage = createMemoryStorage();
    const { port } = createFakeAuthPort();
    const oauth = createOAuthPlatform(
      `${OAUTH_MOBILE_REDIRECT_URL}?code=${SECRET_CODE}`,
      OAUTH_MOBILE_REDIRECT_URL,
    );
    const { service } = createService(port, oauth, 'capacitor://localhost/', storage);
    const onProgress = vi.fn();

    const result = await service.signIn(AuthProvider.GOOGLE, onProgress);

    expect(port.startOAuth).toHaveBeenCalledWith(AuthProvider.GOOGLE, OAUTH_MOBILE_REDIRECT_URL);
    expect(onProgress).toHaveBeenCalledWith({ isAwaitingBrowser: true });
    expect(storage.values.size).toBe(0);
    expect(port.exchangeCode).toHaveBeenCalledWith(SECRET_CODE, 'flow-1');
    expect(result).toEqual({ outcome: SignInOutcome.SIGNED_IN, user: USER_A });
  });

  it('콜백이 없으면 저장된 세션을 쓰고 주소를 건드리지 않는다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_B) });
    const { service, replaceUrl } = createService(port);

    expect(await service.restoreSession()).toEqual({ user: USER_B, errorMessage: null });
    expect(replaceUrl).not.toHaveBeenCalled();
  });
});

describe('AccountController — 계정 상태와 사용자 데이터', () => {
  let controller: AccountController | null = null;

  const startController = async (port: AuthPort, gateway = createFakeGateway()) => {
    const { service } = createService(port);

    controller = createAccountController({
      authService: service,
      subscribeAuth: port.subscribe,
      gateway: gateway.gateway,
    });
    await controller.start();
    await flushPromises();

    return gateway;
  };

  beforeEach(() => {
    resetAccountStore();
    vi.useFakeTimers();
  });

  afterEach(async () => {
    await controller?.signOut();
    controller = null;
    vi.useRealTimers();
  });

  it('세션이 없으면 로그아웃 상태로 시작한다', async () => {
    const { port } = createFakeAuthPort();

    await startController(port);

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();
  });

  it('세션이 있으면 로그인됨으로 시작하고 계정 데이터 세션을 연다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });
    const fake = createFakeGateway();

    fake.setRows(CloudTable.FAVORITE_MOUNTAINS, [
      { mountain_id: 'a', mountain: createMountainFixture('a'), created_at: at(1) },
    ]);
    await startController(port, fake);

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_A });
    expect(getActiveCloudSession()?.userId).toBe(USER_A.id);
    expect(useFavoriteStore.getState().favorites.map((mountain) => mountain.id)).toEqual(['a']);
  });

  it('로그인하면 로그인 중을 거쳐 로그인됨이 된다', async () => {
    const { port } = createFakeAuthPort();

    await startController(port);

    const pending = controller?.signIn(AuthProvider.GOOGLE);

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNING_IN);

    await pending;

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_A });
  });

  it('로그인 대기가 끝나지 않으면(null) 안내와 함께 로그아웃 상태로 돌아간다', async () => {
    const { port } = createFakeAuthPort();
    const { service } = createService(port, createOAuthPlatform(null));

    controller = createAccountController({
      authService: service,
      subscribeAuth: port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();
    await controller.signIn(AuthProvider.GOOGLE);

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
  });

  it('모바일 딥링크 로그인 시트를 닫으면(null) 안내 없이 로그아웃 상태로 돌아간다', async () => {
    const { port } = createFakeAuthPort();
    const { service } = createService(port, createOAuthPlatform(null, OAUTH_MOBILE_REDIRECT_URL));

    controller = createAccountController({
      authService: service,
      subscribeAuth: port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();
    await controller.signIn(AuthProvider.GOOGLE);

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: null,
    });
  });

  it('취소하면 곧바로 로그아웃 상태로 돌아간다', async () => {
    const { port } = createFakeAuthPort();
    const oauth = {
      getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL),
      beginOAuth: vi.fn(() => new Promise<string | null>(() => undefined)),
    };
    const { service } = createService(port, oauth);

    controller = createAccountController({
      authService: service,
      subscribeAuth: port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();
    void controller.signIn(AuthProvider.GOOGLE);
    await flushPromises();
    controller.cancelSignIn();

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: null,
    });
  });

  it('로그아웃하면 계획·즐겨찾기·최근·경로·선택·레이어를 초기화한다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(port);

    usePlanStore.getState().setPlans([createPlanFixture('p1')], LoadState.READY);
    useFavoriteStore.getState().setFavorites([createMountainFixture('a')]);
    useRecentStore.getState().setEntries([{ mountain: createMountainFixture('a'), viewedAt: at(1) }]);
    useRouteStore.getState().setPlanMeta({ planId: 'p1', name: '이전 계정 경로' });
    useSelectionStore.getState().select({ type: ObjectType.MOUNTAIN, id: 'a' });
    useExploreStore.getState().setMountain(createMountainFixture('a'));
    useLayerStore.getState().toggleLayer(LayerId.TRAILS);

    await controller?.signOut();

    expect(port.signOut).toHaveBeenCalled();
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();
    expect(usePlanStore.getState().plans).toEqual([]);
    expect(useFavoriteStore.getState().favorites).toEqual([]);
    expect(useRecentStore.getState().entries).toEqual([]);
    expect(useRouteStore.getState()).toMatchObject({ planId: null, name: '' });
    expect(useSelectionStore.getState().selected).toBeNull();
    expect(useExploreStore.getState().mountain).toBeNull();
    expect(useLayerStore.getState().visibility[LayerId.TRAILS]).toBe(true);
  });

  it('다른 탭 로그아웃(세션 없음 알림)이면 로그인 화면으로 돌아간다', async () => {
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(fakeAuth.port);
    fakeAuth.emit(AuthChangeKind.SIGNED_OUT, null);
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(useAccountStore.getState().errorMessage).toMatch(/[가-힣]/);
    expect(getActiveCloudSession()).toBeNull();
  });

  it('다른 계정으로 바뀌면 이전 계정의 데이터를 지우고 새 세션을 연다', async () => {
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(fakeAuth.port);
    useFavoriteStore.getState().setFavorites([createMountainFixture('a-only')]);
    usePlanStore.getState().setPlans([createPlanFixture('a-plan')], LoadState.READY);

    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    await flushPromises();

    expect(useAccountStore.getState().user).toEqual(USER_B);
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
    expect(useFavoriteStore.getState().favorites).toEqual([]);
    expect(usePlanStore.getState().plans).toEqual([]);
  });

  it('같은 계정의 토큰 갱신 알림은 데이터를 지우지 않는다', async () => {
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(fakeAuth.port);

    const session = getActiveCloudSession();

    useFavoriteStore.getState().setFavorites([createMountainFixture('a')]);
    fakeAuth.emit(AuthChangeKind.TOKEN_REFRESHED, { ...USER_A, displayName: '새 이름' });
    await flushPromises();

    expect(getActiveCloudSession()).toBe(session);
    expect(useFavoriteStore.getState().favorites).toHaveLength(1);
    expect(useAccountStore.getState().user?.displayName).toBe('새 이름');
  });

  it('명시적으로 로그아웃한 뒤 늦게 온 토큰 갱신·로그인 알림은 세션을 다시 열지 않는다', async () => {
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(fakeAuth.port);
    await controller?.signOut();
    fakeAuth.emit(AuthChangeKind.TOKEN_REFRESHED, USER_A);
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    fakeAuth.emit(AuthChangeKind.USER_UPDATED, USER_A);
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();
  });

  it('로그아웃 상태에서 온 토큰 갱신 알림만으로는 로그인되지 않는다', async () => {
    const fakeAuth = createFakeAuthPort();

    await startController(fakeAuth.port);
    fakeAuth.emit(AuthChangeKind.TOKEN_REFRESHED, USER_A);
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();
  });

  it('취소한 시도의 교환이 늦게 성공하면 로컬 세션을 지워 되돌리고 로그인되지 않는다', async () => {
    const exchange = createDeferredUser();
    const fakeAuth = createFakeAuthPort({ exchangeCode: vi.fn(async () => exchange.promise) });
    const { service } = createService(fakeAuth.port);

    controller = createAccountController({
      authService: service,
      subscribeAuth: fakeAuth.port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();

    const pending = controller.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    expect(fakeAuth.port.exchangeCode).toHaveBeenCalled();
    controller.cancelSignIn();
    // supabase-js는 교환이 끝나기 전에 SIGNED_IN을 알린다
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    exchange.resolve(USER_A);
    await pending;
    await flushPromises();
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    fakeAuth.emit(AuthChangeKind.SIGNED_OUT, null);
    await flushPromises();

    expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: null,
    });
    expect(getActiveCloudSession()).toBeNull();
  });

  it('취소 후 다른 공급자로 다시 시도하면 앞 시도의 늦은 결과가 계정을 바꾸지 않는다', async () => {
    const firstExchange = createDeferredUser();
    const exchangeCode = vi.fn(async () => firstExchange.promise);
    const fakeAuth = createFakeAuthPort({ exchangeCode });
    const { service } = createService(fakeAuth.port);
    const seenUserIds: string[] = [];
    const unsubscribe = useAccountStore.subscribe((state) => {
      if (state.user) {
        seenUserIds.push(state.user.id);
      }
    });

    controller = createAccountController({
      authService: service,
      subscribeAuth: fakeAuth.port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();

    const first = controller.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    controller.cancelSignIn();
    exchangeCode.mockImplementation(async () => USER_B);

    const second = controller.signIn(AuthProvider.KAKAO);

    await flushPromises();
    // 앞 시도의 교환이 끝나기 전에는 새 시도를 시작하지 않는다
    expect(fakeAuth.port.startOAuth).toHaveBeenCalledTimes(1);

    firstExchange.resolve(USER_A);
    await Promise.all([first, second]);
    await flushPromises();
    unsubscribe();

    expect(fakeAuth.port.startOAuth).toHaveBeenLastCalledWith(
      AuthProvider.KAKAO,
      OAUTH_LOOPBACK_REDIRECT_URL,
    );
    expect(seenUserIds).not.toContain(USER_A.id);
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
  });

  it('시작(start)이 실패하면 캐시를 비워 다음 호출이 다시 시도하고, 인증 구독은 하나만 남긴다', async () => {
    const unsubscribe = vi.fn();
    const fakeAuth = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });
    const subscribe = vi.mocked(fakeAuth.port.subscribe);
    const subscribeListener = subscribe.getMockImplementation();
    const { service } = createService(fakeAuth.port);
    const restoreSession = vi.spyOn(service, 'restoreSession').mockRejectedValueOnce(new Error('복원 실패'));

    subscribe.mockImplementationOnce((listener) => {
      subscribeListener?.(listener);

      return unsubscribe;
    });
    controller = createAccountController({
      authService: service,
      subscribeAuth: subscribe,
      gateway: createFakeGateway().gateway,
    });

    await expect(controller.start()).rejects.toThrow('복원 실패');
    expect(unsubscribe).toHaveBeenCalledTimes(1);

    await controller.start();
    await controller.start();
    await flushPromises();

    expect(restoreSession).toHaveBeenCalledTimes(2);
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_A });
  });

  it('앞 시도의 교환이 15초 안에 끝나지 않으면 새 시도를 한글 안내와 함께 실패시킨다', async () => {
    const firstExchange = createDeferredUser();
    const fakeAuth = createFakeAuthPort({ exchangeCode: vi.fn(async () => firstExchange.promise) });
    const { service } = createService(fakeAuth.port);

    controller = createAccountController({
      authService: service,
      subscribeAuth: fakeAuth.port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();

    const first = controller.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    controller.cancelSignIn();

    const second = controller.signIn(AuthProvider.KAKAO);

    expect(SIGN_IN_SETTLE_TIMEOUT_MS).toBe(15_000);
    await vi.advanceTimersByTimeAsync(SIGN_IN_SETTLE_TIMEOUT_MS - 1);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNING_IN);

    await vi.advanceTimersByTimeAsync(1);
    await second;

    expect(fakeAuth.port.startOAuth).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: '이전 로그인 처리가 끝나지 않았습니다. 잠시 후 다시 시도해 주세요.',
    });

    // 늦게 끝난 앞 시도의 교환은 새 시도가 없으므로 기존처럼 되돌린다 (알림은 포트가 다음 틱으로 미뤄 그 뒤에 온다)
    firstExchange.resolve(USER_A);
    await first;
    await flushPromises();
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    await flushPromises();

    expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();

    // 그 뒤의 새 시도는 기다리지 않고 바로 시작한다
    vi.mocked(fakeAuth.port.exchangeCode).mockImplementation(async () => USER_B);
    await controller.signIn(AuthProvider.KAKAO);

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
  });

  it('앞 시도의 교환을 기다리는 동안 상한 타이머는 교환이 끝나면 정리된다', async () => {
    const firstExchange = createDeferredUser();
    const fakeAuth = createFakeAuthPort({ exchangeCode: vi.fn(async () => firstExchange.promise) });
    const { service } = createService(fakeAuth.port);

    const first = service.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    service.cancelSignIn();

    const second = service.signIn(AuthProvider.KAKAO);

    await flushPromises();
    vi.mocked(fakeAuth.port.exchangeCode).mockImplementation(async () => USER_B);
    firstExchange.resolve(USER_A);

    expect(await first).toEqual({ outcome: SignInOutcome.SUPERSEDED });
    expect(await second).toEqual({ outcome: SignInOutcome.SIGNED_IN, user: USER_B });
    expect(vi.getTimerCount()).toBe(0);
  });

  /** 앞 시도(GOOGLE)를 취소하고 다음 시도(KAKAO)가 15초 상한을 넘겨 실패한 상태까지 만든다 */
  const abandonPendingExchange = async () => {
    const firstExchange = createDeferredUser();
    const exchangeCode = vi.fn(async () => firstExchange.promise);
    const fakeAuth = createFakeAuthPort({ exchangeCode });
    const browser = createHeldBrowser();
    const { service } = createService(fakeAuth.port, browser.oauth);

    controller = createAccountController({
      authService: service,
      subscribeAuth: fakeAuth.port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();

    const first = controller.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    controller.cancelSignIn();

    const second = controller.signIn(AuthProvider.KAKAO);

    await vi.advanceTimersByTimeAsync(SIGN_IN_SETTLE_TIMEOUT_MS);
    await second;
    expect(useAccountStore.getState().errorMessage).toBe(
      '이전 로그인 처리가 끝나지 않았습니다. 잠시 후 다시 시도해 주세요.',
    );

    return { fakeAuth, firstExchange, first, exchangeCode, browser };
  };

  it('한 번 시간 초과로 실패시킨 앞 교환은 버린 교환으로 보고, 그다음 시도부터는 기다리지 않는다', async () => {
    const { fakeAuth, exchangeCode } = await abandonPendingExchange();

    exchangeCode.mockImplementation(async () => USER_B);

    const third = controller?.signIn(AuthProvider.KAKAO);

    await flushPromises();
    // 앞 교환은 영영 끝나지 않지만 기다리지 않고 바로 시작한다
    expect(fakeAuth.port.startOAuth).toHaveBeenCalledTimes(2);
    await third;

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('버린 교환이 늦게 성공해도 지금 로그인된 사용자와 같으면 그대로 둔다', async () => {
    const { fakeAuth, firstExchange, first, exchangeCode } = await abandonPendingExchange();

    exchangeCode.mockImplementation(async () => USER_B);
    await controller?.signIn(AuthProvider.KAKAO);
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    firstExchange.resolve(USER_B);
    await first;
    await flushPromises();
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    await flushPromises();

    expect(fakeAuth.port.signOut).not.toHaveBeenCalled();
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
  });

  it('버린 교환이 늦게 성공했는데 로그인된 세션이 없으면 로컬 세션을 지워 되돌린다', async () => {
    const { fakeAuth, firstExchange, first } = await abandonPendingExchange();

    // 실제 포트는 알림을 다음 틱으로 미루므로 교환 결과 처리가 먼저 끝나고 알림이 온다
    firstExchange.resolve(USER_A);
    await first;
    await flushPromises();
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    await flushPromises();

    expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();
  });

  it('버린 교환이 다른 사용자로 늦게 성공하면 로그아웃시키고 다시 로그인하라고 안내한다', async () => {
    const { fakeAuth, firstExchange, first, exchangeCode } = await abandonPendingExchange();

    exchangeCode.mockImplementation(async () => USER_B);
    await controller?.signIn(AuthProvider.KAKAO);
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);

    // supabase-js는 교환을 마치기 전에 세션을 저장한다 (세션 저장소가 A로 덮였다). 알림은 포트가 다음 틱으로 미룬다
    firstExchange.resolve(USER_A);
    await first;
    await flushPromises();
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    await flushPromises();

    expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: SIGN_IN_CONFLICT_MESSAGE,
    });
    expect(getActiveCloudSession()).toBeNull();
  });

  describe('버린 교환이 새 시도의 브라우저 대기 중에 성공', () => {
    /** 버린 교환(GOOGLE)이 남은 채로 새 시도(KAKAO)를 브라우저 대기에 두고, 그 사이 버린 교환이 lateUser로 성공한다 */
    const settleAbandonedDuringNextAttempt = async (lateUser: AccountUser, nextUser: AccountUser) => {
      const abandoned = await abandonPendingExchange();
      const { fakeAuth, firstExchange, first, exchangeCode, browser } = abandoned;

      exchangeCode.mockImplementation(async () => nextUser);
      browser.hold();

      const next = controller?.signIn(AuthProvider.KAKAO);

      await flushPromises();
      expect(useAccountStore.getState()).toMatchObject({
        status: AccountStatus.SIGNING_IN,
        isAwaitingBrowser: true,
      });

      firstExchange.resolve(lateUser);
      await first;
      await flushPromises();
      // 버린 교환의 늦은 알림 (포트가 다음 틱으로 미룬다) — 진행 중인 시도를 바꾸지 않는다
      fakeAuth.emit(AuthChangeKind.SIGNED_IN, lateUser);
      await flushPromises();

      // 진행 중인 시도의 verifier를 지우지 않도록 곧바로 로그아웃하지 않는다
      expect(fakeAuth.port.signOut).not.toHaveBeenCalled();
      expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNING_IN);

      return { fakeAuth, browser, next };
    };

    it('새 시도가 같은 사용자로 성공하면 그대로 로그인된다', async () => {
      const { fakeAuth, browser, next } = await settleAbandonedDuringNextAttempt(USER_B, USER_B);

      browser.release(CALLBACK_URL);
      await next;
      await flushPromises();
      fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
      await flushPromises();

      expect(fakeAuth.port.signOut).not.toHaveBeenCalled();
      expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
      expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
      expect(fakeAuth.getStoredUserId()).toBe(USER_B.id);
    });

    it('새 시도가 다른 사용자로 성공하면 세션 저장소가 덮였을 수 있으므로 안내와 함께 로그아웃시킨다', async () => {
      const { fakeAuth, browser, next } = await settleAbandonedDuringNextAttempt(USER_A, USER_B);

      browser.release(CALLBACK_URL);
      await next;
      await flushPromises();
      fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
      fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
      await flushPromises();

      expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
      expect(useAccountStore.getState()).toMatchObject({
        status: AccountStatus.SIGNED_OUT,
        errorMessage: SIGN_IN_CONFLICT_MESSAGE,
      });
      expect(getActiveCloudSession()).toBeNull();
      expect(fakeAuth.getStoredUserId()).toBeNull();
    });

    it('새 시도가 실패하면 그때 버린 교환의 세션을 지워 되돌린다', async () => {
      const { fakeAuth, browser, next } = await settleAbandonedDuringNextAttempt(USER_A, USER_B);

      browser.release(`${OAUTH_LOOPBACK_REDIRECT_URL}?error=access_denied`);
      await next;
      await flushPromises();
      fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
      await flushPromises();

      expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
      expect(useAccountStore.getState()).toMatchObject({
        status: AccountStatus.SIGNED_OUT,
        errorMessage: '로그인을 취소했거나 권한을 허용하지 않았습니다.',
      });
      expect(getActiveCloudSession()).toBeNull();
      expect(fakeAuth.getStoredUserId()).toBeNull();
    });

    it('새 시도를 취소하면 그때 되돌리고, 그 뒤의 시도는 정상으로 로그인한다', async () => {
      const { fakeAuth, browser, next } = await settleAbandonedDuringNextAttempt(USER_A, USER_B);

      controller?.cancelSignIn();
      await flushPromises();

      expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);

      // 취소한 시도의 브라우저 대기는 시간 초과(null)로 끝난다
      browser.release(null);
      await next;
      await flushPromises();
      fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
      await flushPromises();

      expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
      expect(useAccountStore.getState()).toMatchObject({
        status: AccountStatus.SIGNED_OUT,
        errorMessage: null,
      });
      expect(fakeAuth.getStoredUserId()).toBeNull();

      await controller?.signIn(AuthProvider.KAKAO);

      expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
      expect(fakeAuth.getStoredUserId()).toBe(USER_B.id);
    });
  });

  it('버린 교환이 끝나지 않았어도 진행 중인 시도가 없으면 다른 탭의 로그인 알림을 받는다', async () => {
    const { fakeAuth } = await abandonPendingExchange();

    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    await flushPromises();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
  });

  it('로그아웃 실패로 세션 항목을 직접 지웠으면(SIGNED_OUT 알림 없음) 다음 로그인 전에도 다른 탭의 알림을 받는다', async () => {
    const fakeAuth = createFakeAuthPort({
      getSessionUser: vi.fn(async () => USER_A),
      signOut: vi.fn(async () => {
        throw new Error('잠금 시간 초과');
      }),
    });

    await startController(fakeAuth.port);
    await controller?.signOut();
    // 이미 대기 중이던 늦은 알림은 계속 무시한다
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    await flushPromises();
    expect(getActiveCloudSession()).toBeNull();

    await vi.advanceTimersByTimeAsync(0);
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_B);
    await flushPromises();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_B });
    expect(getActiveCloudSession()?.userId).toBe(USER_B.id);
  });

  it('인증 포트가 세션 항목을 직접 지웠다고 알리면 되돌린 계정 기록도 지워 그 계정의 다른 탭 로그인을 받는다', async () => {
    const exchange = createDeferredUser();
    const fakeAuth = createFakeAuthPort({
      exchangeCode: vi.fn(async () => exchange.promise),
      signOut: vi.fn(async () => true),
    });
    const { service } = createService(fakeAuth.port);

    controller = createAccountController({
      authService: service,
      subscribeAuth: fakeAuth.port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();

    const pending = controller.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    controller.cancelSignIn();
    exchange.resolve(USER_A);
    await pending;
    await flushPromises();
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    await flushPromises();
    expect(getActiveCloudSession()).toBeNull();

    await vi.advanceTimersByTimeAsync(0);
    fakeAuth.emit(AuthChangeKind.SIGNED_IN, USER_A);
    await flushPromises();

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_IN, user: USER_A });
  });

  it('인증 클라이언트의 로그아웃이 실패(throw)해도 로그아웃을 마치고 이 기기의 세션 항목을 직접 지운다', async () => {
    const { port } = createFakeAuthPort({
      getSessionUser: vi.fn(async () => USER_A),
      signOut: vi.fn(async () => {
        throw new Error('잠금 시간 초과');
      }),
    });

    await startController(port);
    await expect(controller?.signOut()).resolves.toBeUndefined();

    expect(port.clearLocalSession).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(getActiveCloudSession()).toBeNull();

    // 인증 만료 처리(void signOut)에서도 처리되지 않은 예외 없이 끝난다
    controller = createAccountController({
      authService: createService(port).service,
      subscribeAuth: port.subscribe,
      gateway: createFakeGateway().gateway,
    });
    await controller.start();
    reportCloudError(new CloudRequestError(CloudErrorKind.AUTH_EXPIRED));
    await flushPromises();

    expect(port.clearLocalSession).toHaveBeenCalledTimes(2);
    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
  });

  it('취소한 시도의 늦은 성공을 되돌리는 로그아웃이 실패해도 세션 항목을 지우고 예외를 남기지 않는다', async () => {
    const exchange = createDeferredUser();
    const fakeAuth = createFakeAuthPort({
      exchangeCode: vi.fn(async () => exchange.promise),
      signOut: vi.fn(async () => {
        throw new Error('잠금 시간 초과');
      }),
    });
    const { service } = createService(fakeAuth.port);

    const pending = service.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    service.cancelSignIn();
    exchange.resolve(USER_A);

    expect(await pending).toEqual({ outcome: SignInOutcome.SUPERSEDED });
    expect(fakeAuth.port.clearLocalSession).toHaveBeenCalledTimes(1);
  });

  it('인증 만료 오류가 보고되면 로그아웃하고 만료 안내를 보여준다', async () => {
    const { port } = createFakeAuthPort({ getSessionUser: vi.fn(async () => USER_A) });

    await startController(port);
    reportCloudError(new CloudRequestError(CloudErrorKind.AUTH_EXPIRED));
    await flushPromises();

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
    expect(useAccountStore.getState().errorMessage).toContain('만료');
    expect(port.signOut).toHaveBeenCalled();
  });
});

describe('AuthService — 예상치 못한 예외에도 시도 정리', () => {
  /** message를 읽으면 던지는 오류 — 실패 문구를 만드는 중에 예외가 나는 경우를 흉내 낸다 */
  const createPoisonedError = (): Error => {
    const error = new Error('placeholder');

    Object.defineProperty(error, 'message', {
      get: () => {
        throw new Error('문구를 읽을 수 없음');
      },
    });

    return error;
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('로그인 흐름이 예외를 던져도 교환 실패 문구로 끝나고, 기록해 둔 버린 교환의 늦은 성공을 되돌린다', async () => {
    const firstExchange = createDeferredUser();
    const fakeAuth = createFakeAuthPort({ exchangeCode: vi.fn(async () => firstExchange.promise) });
    let rejectHeld: (error: unknown) => void = () => undefined;
    let isHolding = false;
    const oauth = {
      getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL),
      beginOAuth: vi.fn(async () => {
        if (!isHolding) {
          return CALLBACK_URL;
        }

        return new Promise<string | null>((_resolve, reject) => {
          rejectHeld = reject;
        });
      }),
    };
    const { service } = createService(fakeAuth.port, oauth);

    // 앞 시도의 교환을 15초 넘게 끌어 버린 교환으로 만든다
    const first = service.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    service.cancelSignIn();

    const second = service.signIn(AuthProvider.KAKAO);

    await vi.advanceTimersByTimeAsync(SIGN_IN_SETTLE_TIMEOUT_MS);
    expect((await second).outcome).toBe(SignInOutcome.FAILED);

    // 새 시도가 브라우저를 기다리는 사이 버린 교환이 늦게 성공한다 (진행 중인 시도가 있으므로 기록만 한다)
    isHolding = true;

    const third = service.signIn(AuthProvider.KAKAO);

    await flushPromises();
    firstExchange.resolve(USER_A);
    expect(await first).toEqual({ outcome: SignInOutcome.SUPERSEDED });
    expect(fakeAuth.port.signOut).not.toHaveBeenCalled();

    rejectHeld(createPoisonedError());

    expect(await third).toEqual({
      outcome: SignInOutcome.FAILED,
      message: '로그인을 마치지 못했습니다. 다시 시도해 주세요.',
    });
    // 예외로 끝나도 finishAttempt를 거쳐 기록해 둔 늦은 성공을 되돌린다
    expect(fakeAuth.port.signOut).toHaveBeenCalledTimes(1);
    expect(fakeAuth.getStoredUserId()).toBeNull();

    // 진행 중인 시도 표시가 풀려 그 사용자의 로그인 알림을 더는 기록해 둔 사용자로 보지 않는다
    isHolding = false;
    vi.mocked(fakeAuth.port.exchangeCode).mockImplementation(async () => USER_B);
    expect(await service.signIn(AuthProvider.KAKAO)).toEqual({
      outcome: SignInOutcome.SIGNED_IN,
      user: USER_B,
    });
  });

  /** 로그아웃이 throw 하고 직접 지우기도 던지는(계약 위반) 포트 — 늦은 성공의 되돌리기가 reject 한다 */
  const createBrokenSignOutPort = (exchange: ReturnType<typeof createDeferredUser>) =>
    createFakeAuthPort({
      exchangeCode: vi.fn(async () => exchange.promise),
      signOut: vi.fn(async () => {
        throw new Error('잠금 시간 초과');
      }),
      clearLocalSession: vi.fn(() => {
        throw new Error('저장소 접근 거부');
      }),
    });

  it('앞 교환의 되돌리기가 reject 해도 기다리던 새 시도는 reject 없이 진행한다', async () => {
    const firstExchange = createDeferredUser();
    const fakeAuth = createBrokenSignOutPort(firstExchange);
    const { service } = createService(fakeAuth.port);

    const first = service.signIn(AuthProvider.GOOGLE);

    await flushPromises();
    service.cancelSignIn();

    const second = service.signIn(AuthProvider.KAKAO);

    await flushPromises();
    vi.mocked(fakeAuth.port.exchangeCode).mockImplementation(async () => USER_B);
    firstExchange.resolve(USER_A);

    // 예외로 끝나도 reject 하지 않는다 (취소된 시도이므로 대체됨)
    expect(await first).toEqual({ outcome: SignInOutcome.SUPERSEDED });
    expect(await second).toEqual({ outcome: SignInOutcome.SIGNED_IN, user: USER_B });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('앞 교환의 되돌리기가 reject 하고 기다리는 시도가 없어도 처리되지 않은 reject를 남기지 않는다', async () => {
    vi.useRealTimers();

    const unhandled: unknown[] = [];
    const handleUnhandledRejection = (reason: unknown) => {
      unhandled.push(reason);
    };

    process.on('unhandledRejection', handleUnhandledRejection);

    try {
      const firstExchange = createDeferredUser();
      const fakeAuth = createBrokenSignOutPort(firstExchange);
      const { service } = createService(fakeAuth.port);

      const first = service.signIn(AuthProvider.GOOGLE);

      await flushPromises();
      service.cancelSignIn();
      firstExchange.resolve(USER_A);

      expect(await first).toEqual({ outcome: SignInOutcome.SUPERSEDED });

      // unhandledRejection은 마이크로태스크가 모두 끝난 뒤 알린다
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', handleUnhandledRejection);
    }
  });
});
