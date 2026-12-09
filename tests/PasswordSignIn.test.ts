import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { toCloudErrorMessage } from '@shared/cloud/CloudErrorMessage';
import { OAUTH_LOOPBACK_REDIRECT_URL } from '@shared/cloud/OAuthCallback';
import type { AccountController } from '@renderer/cloud/AccountController';
import { createAccountController } from '@renderer/cloud/AccountController';
import type { AuthChangeListener, AuthPort } from '@renderer/cloud/AuthPort';
import { createAuthService } from '@renderer/cloud/AuthService';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { getActiveCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import type { PasswordSignIn } from '@renderer/cloud/PasswordSignIn';
import {
  PASSWORD_SIGN_IN_FAILED_MESSAGE,
  createSupabasePasswordSignIn,
  toPasswordSignInErrorMessage,
} from '@renderer/cloud/PasswordSignIn';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { AccountStatus } from '@renderer/model/AccountStatus';
import type { AccountUser } from '@renderer/model/AccountUser';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';
import { useAccountStore } from '@renderer/state/AccountStore';
import { createFakeGateway, flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const USER: AccountUser = { id: 'user-review', displayName: null, email: 'review@example.com' };
const EMAIL = 'review@example.com';
const PASSWORD = 'not-a-real-password';

type SupabaseClientArgument = Parameters<typeof createSupabasePasswordSignIn>[0];

const createFakeAuthPort = () => {
  let listener: AuthChangeListener | null = null;

  const port: AuthPort = {
    getSessionUser: vi.fn(async () => null),
    startOAuth: vi.fn(async () => ({ url: 'https://example.supabase.co/auth/v1/authorize', flowId: null })),
    exchangeCode: vi.fn(async () => USER),
    signOut: vi.fn(async () => false),
    clearLocalSession: vi.fn(),
    subscribe: vi.fn((next: AuthChangeListener) => {
      listener = next;

      return () => {
        listener = null;
      };
    }),
  };

  return { port, emit: (kind: AuthChangeKind, user: AccountUser | null) => listener?.(kind, user) };
};

/** resolve·reject를 밖에서 정하는 약속 (응답을 기다리는 사이의 동작을 보기 위해) */
const createDeferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

describe('createSupabasePasswordSignIn — Supabase 호출', () => {
  it('성공하면 화면에 쓰는 사용자 정보만 돌려준다', async () => {
    const signInWithPassword = vi.fn(async () => ({
      data: { user: { id: USER.id, email: USER.email, user_metadata: {} } },
      error: null,
    }));
    const signIn = createSupabasePasswordSignIn({ auth: { signInWithPassword } } as unknown as SupabaseClientArgument);

    await expect(signIn(EMAIL, PASSWORD)).resolves.toEqual(USER);
    expect(signInWithPassword).toHaveBeenCalledWith({ email: EMAIL, password: PASSWORD });
  });

  it('오류 결과면 분류된 오류로 reject 한다', async () => {
    const signInWithPassword = vi.fn(async () => ({
      data: { user: null },
      error: { message: 'Invalid login credentials', status: 400 },
    }));
    const signIn = createSupabasePasswordSignIn({ auth: { signInWithPassword } } as unknown as SupabaseClientArgument);

    await expect(signIn(EMAIL, PASSWORD)).rejects.toBeInstanceOf(CloudRequestError);
  });
});

describe('toPasswordSignInErrorMessage — 실패 안내', () => {
  it('네트워크 오류는 네트워크 안내를, 그 밖은 자격 증명 안내를 보인다', () => {
    expect(toPasswordSignInErrorMessage(new CloudRequestError(CloudErrorKind.NETWORK))).toBe(
      toCloudErrorMessage(CloudErrorKind.NETWORK),
    );
    expect(toPasswordSignInErrorMessage(new CloudRequestError(CloudErrorKind.UNKNOWN))).toBe(
      PASSWORD_SIGN_IN_FAILED_MESSAGE,
    );
    expect(toPasswordSignInErrorMessage(new Error('Invalid login credentials'))).toBe(PASSWORD_SIGN_IN_FAILED_MESSAGE);
  });
});

describe('AccountController — 이메일·비밀번호 로그인', () => {
  let controller: AccountController | null = null;

  const startController = async (port: AuthPort, passwordSignIn: PasswordSignIn | null) => {
    const service = createAuthService({
      auth: port,
      oauth: { getOAuthRedirectUrl: vi.fn(async () => OAUTH_LOOPBACK_REDIRECT_URL), beginOAuth: vi.fn() },
      getCurrentUrl: () => 'file:///app/index.html',
      replaceUrl: vi.fn(),
    });

    controller = createAccountController({
      authService: service,
      subscribeAuth: port.subscribe,
      gateway: createFakeGateway().gateway,
      passwordSignIn,
    });
    await controller.start();
    await flushPromises();

    return controller;
  };

  beforeEach(() => {
    useAccountStore.setState({
      status: AccountStatus.CHECKING,
      user: null,
      pendingProvider: null,
      isAwaitingBrowser: false,
      errorMessage: null,
      hasCheckedSession: false,
      isLoginDialogOpen: false,
      loginReason: null,
    });
    resetUserData();
  });

  afterEach(async () => {
    await controller?.signOut();
    controller = null;
    setActiveCloudSession(null);
  });

  it('성공하면 로그인 상태가 되고 계정 세션이 열리며 로그인 창이 닫힌다', async () => {
    const { port } = createFakeAuthPort();
    const passwordSignIn = vi.fn(async () => USER);
    const started = await startController(port, passwordSignIn);

    useAccountStore.getState().openLoginDialog();
    await started.signInWithPassword(EMAIL, PASSWORD);

    expect(passwordSignIn).toHaveBeenCalledWith(EMAIL, PASSWORD);
    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_IN,
      user: USER,
      isLoginDialogOpen: false,
      errorMessage: null,
    });
    expect(getActiveCloudSession()?.userId).toBe(USER.id);
  });

  it('응답을 기다리는 동안에는 공급자 없이 진행 중 상태다', async () => {
    const { port } = createFakeAuthPort();
    const deferred = createDeferred<AccountUser>();
    const started = await startController(port, () => deferred.promise);
    const pending = started.signInWithPassword(EMAIL, PASSWORD);

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNING_IN, pendingProvider: null });

    deferred.resolve(USER);
    await pending;

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_IN);
  });

  it('자격 증명이 틀리면 비로그인으로 돌아가고 안내와 함께 로그인 창을 연다', async () => {
    const { port } = createFakeAuthPort();
    const started = await startController(port, async () => {
      throw new CloudRequestError(CloudErrorKind.UNKNOWN);
    });

    await started.signInWithPassword(EMAIL, PASSWORD);

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      user: null,
      errorMessage: PASSWORD_SIGN_IN_FAILED_MESSAGE,
      isLoginDialogOpen: true,
    });
    expect(getActiveCloudSession()).toBeNull();
  });

  it('응답 전에 취소하면 늦게 성공해도 로그인하지 않고 만들어진 세션을 지운다', async () => {
    const { port, emit } = createFakeAuthPort();
    const deferred = createDeferred<AccountUser>();
    const started = await startController(port, () => deferred.promise);
    const pending = started.signInWithPassword(EMAIL, PASSWORD);

    started.cancelSignIn();
    deferred.resolve(USER);
    await pending;
    // 인증 클라이언트가 뒤늦게 알리는 SIGNED_IN은 로그아웃 처리 중이라 무시된다
    emit(AuthChangeKind.SIGNED_IN, USER);
    await flushPromises();

    expect(port.signOut).toHaveBeenCalledTimes(1);
    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, user: null });
    expect(getActiveCloudSession()).toBeNull();
  });

  it('응답 전에 취소하면 늦은 실패는 안내를 띄우지 않는다', async () => {
    const { port } = createFakeAuthPort();
    const deferred = createDeferred<AccountUser>();
    const started = await startController(port, () => deferred.promise);
    const pending = started.signInWithPassword(EMAIL, PASSWORD);

    started.cancelSignIn();
    deferred.reject(new CloudRequestError(CloudErrorKind.UNKNOWN));
    await pending;

    expect(useAccountStore.getState()).toMatchObject({ status: AccountStatus.SIGNED_OUT, errorMessage: null });
  });

  it('이미 로그인 진행 중이거나 로그인된 상태면 다시 시작하지 않는다', async () => {
    const { port } = createFakeAuthPort();
    const passwordSignIn = vi.fn(async () => USER);
    const started = await startController(port, passwordSignIn);

    await started.signInWithPassword(EMAIL, PASSWORD);
    await started.signInWithPassword(EMAIL, PASSWORD);

    expect(passwordSignIn).toHaveBeenCalledTimes(1);
  });

  it('이메일 로그인이 연결되지 않았으면 아무것도 하지 않는다', async () => {
    const { port } = createFakeAuthPort();
    const started = await startController(port, null);

    await started.signInWithPassword(EMAIL, PASSWORD);

    expect(useAccountStore.getState().status).toBe(AccountStatus.SIGNED_OUT);
  });
});
