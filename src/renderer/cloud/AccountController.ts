import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { toCloudErrorMessage } from '@shared/cloud/CloudErrorMessage';
import { AccountStatus } from '@renderer/model/AccountStatus';
import type { AccountUser } from '@renderer/model/AccountUser';
import { AuthChangeKind } from '@renderer/model/AuthChangeKind';
import { SignInOutcome } from '@renderer/model/SignInOutcome';
import { useAccountStore } from '@renderer/state/AccountStore';
import type { AuthPort } from './AuthPort';
import type { AuthService } from './AuthService';
import type { BillingGateway } from './BillingGateway';
import { discardPendingBillingCallback, hasSubscribeIntent } from './BillingReturn';
import { registerAuthExpiredHandler } from './CloudErrorReporter';
import type { CloudGateway } from './CloudGateway';
import { createCloudSession, getActiveCloudSession, setActiveCloudSession } from './CloudSession';
import { loadFavorites } from './FavoriteService';
import { notifyGuestSignIn } from './GuestSignIn';
import { PLUS_LOGIN_REASON } from './LoginReason';
import type { PasswordSignIn } from './PasswordSignIn';
import { toPasswordSignInErrorMessage } from './PasswordSignIn';
import { loadRecent } from './RecentService';
import type { SettingsSync } from './SettingsSync';
import { createSettingsSync } from './SettingsSync';
import { startSubscriptionSession } from './SubscriptionService';
import { resetUserData } from './UserDataReset';

const SIGNED_OUT_ELSEWHERE_MESSAGE = '로그인이 해제되었습니다. 다시 로그인해 주세요.';

/** 결제창에서 돌아왔는데 로그인이 풀려 있어 결제 확인 정보를 버렸을 때 */
export const BILLING_RETURN_SIGNED_OUT_MESSAGE =
  '로그인이 풀려 있어 카드 등록을 마무리하지 못했습니다. 로그인한 뒤 구독을 다시 진행해 주세요.';

export interface AccountControllerDependencies {
  authService: AuthService;
  subscribeAuth: AuthPort['subscribe'];
  gateway: CloudGateway;
  /** 결제 Edge Function (웹만). 없으면 결제 요청은 NOT_CONFIGURED — 구독 상태 읽기는 gateway로 한다 */
  billing?: BillingGateway | null;
  /** 이메일·비밀번호 로그인 (운영자가 발급한 계정). 없으면 이메일 로그인은 아무것도 하지 않는다 */
  passwordSignIn?: PasswordSignIn | null;
}

export interface AccountController {
  /** 웹 콜백·저장된 세션을 확인하고 인증 상태 알림을 구독한다 */
  start: () => Promise<void>;
  signIn: (provider: AuthProvider) => Promise<void>;
  /** 이메일·비밀번호로 로그인한다. 비밀번호는 저장하거나 기록하지 않는다 */
  signInWithPassword: (email: string, password: string) => Promise<void>;
  cancelSignIn: () => void;
  /** 세션을 지우고 사용자 데이터를 초기화한 뒤 비로그인 상태로. message가 있으면 그 안내와 함께 로그인 창을 연다 */
  signOut: (message?: string | null) => Promise<void>;
}

/**
 * 계정 상태(AccountStore)와 계정 데이터 세션의 수명을 관리한다.
 * - 로그인되면 계정별 저장소 세션을 열고 설정 동기화·즐겨찾기·최근 본 산·구독 상태를 불러온다
 *   (결제창에서 돌아온 결과가 있으면 구독 확정까지).
 * - 로그아웃·다른 탭 로그아웃·토큰 만료·계정 전환이면 동기화를 멈추고 사용자 데이터를 모두 비운다.
 *   명시적 로그아웃 외에는 안내 문구와 함께 로그인 창을 연다 (F12-A).
 * - 비로그인 → 로그인은 본 화면을 다시 마운트하지 않으므로 계획 목록 다시 불러오기 등을 알린다 (notifyGuestSignIn).
 */
export const createAccountController = ({
  authService,
  subscribeAuth,
  gateway,
  billing = null,
  passwordSignIn = null,
}: AccountControllerDependencies): AccountController => {
  let settingsSync: SettingsSync | null = null;
  let startPromise: Promise<void> | null = null;

  const closeSession = (): void => {
    settingsSync?.stop();
    settingsSync = null;
    registerAuthExpiredHandler(null);

    if (getActiveCloudSession()) {
      setActiveCloudSession(null);
      resetUserData();
    }
  };

  const deactivate = (message: string | null): void => {
    closeSession();
    useAccountStore.getState().setSignedOut(message);
  };

  /** authService.signOut은 인증 클라이언트가 실패해도 이 기기의 세션 항목을 지우고 reject 하지 않는다 */
  const signOut: AccountController['signOut'] = async (message = null) => {
    deactivate(message);
    await authService.signOut();
  };

  // 버린 로그인 교환이 다른 사용자로 늦게 성공하면(세션 저장소가 덮였을 수 있음) 안내와 함께 로그아웃한다
  authService.setSignInConflictHandler((message) => {
    void signOut(message);
  });

  const activate = (user: AccountUser): void => {
    if (getActiveCloudSession()?.userId === user.id) {
      useAccountStore.getState().setSignedIn(user);

      return;
    }

    // 본 화면이 이미 비로그인 상태로 떠 있었는지 — 첫 세션 확인이 끝났으면 본 화면이 떠 있다
    // (첫 확인 전이면 본 화면이 아직 없어 마운트가 불러온다. 시작 실패 뒤 다시 시작해 세션을 복원한 경우도 알린다)
    const isGuestSignIn = !getActiveCloudSession() && useAccountStore.getState().hasCheckedSession;

    closeSession();

    const session = createCloudSession(user.id, gateway, { billing });

    setActiveCloudSession(session);
    registerAuthExpiredHandler(() => {
      void signOut(toCloudErrorMessage(CloudErrorKind.AUTH_EXPIRED));
    });
    useAccountStore.getState().setSignedIn(user);
    settingsSync = createSettingsSync({ repository: session.settings });
    void settingsSync.start();
    void loadFavorites();
    void loadRecent();
    void startSubscriptionSession();

    if (isGuestSignIn) {
      notifyGuestSignIn();
    }
  };

  /**
   * 다른 탭 로그인·로그아웃, 토큰 갱신·만료 알림.
   * 세션은 SIGNED_IN에서만 새로 연다 — 토큰 갱신·사용자 변경은 이미 열린 같은 계정의 정보만 갱신한다
   * (명시적 로그아웃 뒤 늦게 온 TOKEN_REFRESHED 등이 세션을 다시 열지 않게). 취소한 시도의 결과 등은 AuthService가 거른다.
   */
  const handleAuthChange = (kind: AuthChangeKind, user: AccountUser | null): void => {
    if (authService.shouldIgnoreAuthChange(kind, user)) {
      return;
    }

    if (kind === AuthChangeKind.SIGNED_IN && user) {
      activate(user);

      return;
    }

    if (user && getActiveCloudSession()?.userId === user.id) {
      useAccountStore.getState().setSignedIn(user);

      return;
    }

    if (!user && getActiveCloudSession()) {
      deactivate(SIGNED_OUT_ELSEWHERE_MESSAGE);
    }
  };

  /** 실패하면 인증 구독을 해제한다 — 다시 시작할 때 구독이 겹치지 않게 */
  const runStart = async (): Promise<void> => {
    useAccountStore.getState().beginChecking();

    const unsubscribe = subscribeAuth(handleAuthChange);

    try {
      const { user, errorMessage } = await authService.restoreSession();

      if (user) {
        activate(user);

        return;
      }

      // 확정은 복귀 시점의 로그인 사용자에게만 한다 — 나중에 다른 계정으로 로그인해 확정이 나가지 않게 바로 버린다
      const hasDroppedBilling = discardPendingBillingCallback();

      if (getActiveCloudSession()) {
        return;
      }

      const message = errorMessage ?? (hasDroppedBilling ? BILLING_RETURN_SIGNED_OUT_MESSAGE : null);

      // 안내 문구가 있으면 그 문구와 함께 로그인 창을 연다
      useAccountStore.getState().setSignedOut(message);

      // `?subscribe=1`로 들어왔으면 Plus 안내와 함께 로그인 창을 연다. 표지는 남겨 로그인 뒤 구독 화면을 연다
      if (message === null && hasSubscribeIntent()) {
        useAccountStore.getState().openLoginDialog(PLUS_LOGIN_REASON);
      }
    } catch (error) {
      unsubscribe();

      throw error;
    }
  };

  /** 한 번만 시작한다 (여러 번 불러도 같은 시작을 기다린다). 실패하면 캐시를 비워 다음 호출이 다시 시도한다 */
  const start = async (): Promise<void> => {
    startPromise ??= runStart().catch((error: unknown) => {
      startPromise = null;

      throw error;
    });
    await startPromise;
  };

  const signIn = async (provider: AuthProvider): Promise<void> => {
    const store = useAccountStore.getState();

    if (!store.beginSigningIn(provider)) {
      return;
    }

    const result = await authService.signIn(provider, ({ isAwaitingBrowser }) => {
      useAccountStore.getState().setAwaitingBrowser(isAwaitingBrowser);
    });

    if (result.outcome === SignInOutcome.SIGNED_IN) {
      activate(result.user);

      return;
    }

    if (
      result.outcome === SignInOutcome.SUPERSEDED ||
      useAccountStore.getState().status !== AccountStatus.SIGNING_IN
    ) {
      return;
    }

    useAccountStore.getState().setSignedOut(result.message);
  };

  /**
   * 이메일·비밀번호 로그인. 응답을 기다리는 사이 취소했으면(진행 중 상태가 아니면) 방금 만든 세션을 지운다 —
   * 뒤따르는 SIGNED_IN 알림은 로그아웃 처리 중이라 무시된다.
   */
  const signInWithPassword = async (email: string, password: string): Promise<void> => {
    if (!passwordSignIn || !useAccountStore.getState().beginSigningIn(null)) {
      return;
    }

    const isStillSigningIn = (): boolean => {
      const { status, pendingProvider } = useAccountStore.getState();

      return status === AccountStatus.SIGNING_IN && pendingProvider === null;
    };

    try {
      const user = await passwordSignIn(email, password);

      if (!isStillSigningIn()) {
        await authService.signOut();

        return;
      }

      activate(user);
    } catch (error) {
      if (isStillSigningIn()) {
        useAccountStore.getState().setSignedOut(toPasswordSignInErrorMessage(error));
      }
    }
  };

  const cancelSignIn = (): void => {
    authService.cancelSignIn();

    if (useAccountStore.getState().status === AccountStatus.SIGNING_IN) {
      useAccountStore.getState().setSignedOut(null);
    }
  };

  return { start, signIn, signInWithPassword, cancelSignIn, signOut };
};
