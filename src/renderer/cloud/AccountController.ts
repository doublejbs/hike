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
import { registerAuthExpiredHandler } from './CloudErrorReporter';
import type { CloudGateway } from './CloudGateway';
import { createCloudSession, getActiveCloudSession, setActiveCloudSession } from './CloudSession';
import { loadFavorites } from './FavoriteService';
import { loadRecent } from './RecentService';
import type { SettingsSync } from './SettingsSync';
import { createSettingsSync } from './SettingsSync';
import { resetUserData } from './UserDataReset';

const SIGNED_OUT_ELSEWHERE_MESSAGE = '로그인이 해제되었습니다. 다시 로그인해 주세요.';

export interface AccountControllerDependencies {
  authService: AuthService;
  subscribeAuth: AuthPort['subscribe'];
  gateway: CloudGateway;
}

export interface AccountController {
  /** 웹 콜백·저장된 세션을 확인하고 인증 상태 알림을 구독한다 */
  start: () => Promise<void>;
  signIn: (provider: AuthProvider) => Promise<void>;
  cancelSignIn: () => void;
  /** 세션을 지우고 사용자 데이터를 초기화한 뒤 로그인 화면으로. message는 로그인 화면 안내 */
  signOut: (message?: string | null) => Promise<void>;
}

/**
 * 계정 상태(AccountStore)와 계정 데이터 세션의 수명을 관리한다.
 * - 로그인되면 계정별 저장소 세션을 열고 설정 동기화·즐겨찾기·최근 본 산을 불러온다.
 * - 로그아웃·다른 탭 로그아웃·토큰 만료·계정 전환이면 동기화를 멈추고 사용자 데이터를 모두 비운다.
 */
export const createAccountController = ({
  authService,
  subscribeAuth,
  gateway,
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

    closeSession();

    const session = createCloudSession(user.id, gateway);

    setActiveCloudSession(session);
    registerAuthExpiredHandler(() => {
      void signOut(toCloudErrorMessage(CloudErrorKind.AUTH_EXPIRED));
    });
    useAccountStore.getState().setSignedIn(user);
    settingsSync = createSettingsSync({ repository: session.settings });
    void settingsSync.start();
    void loadFavorites();
    void loadRecent();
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
      } else if (!getActiveCloudSession()) {
        useAccountStore.getState().setSignedOut(errorMessage);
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

  const cancelSignIn = (): void => {
    authService.cancelSignIn();

    if (useAccountStore.getState().status === AccountStatus.SIGNING_IN) {
      useAccountStore.getState().setSignedOut(null);
    }
  };

  return { start, signIn, cancelSignIn, signOut };
};
