import { create } from 'zustand';
import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { AccountStatus } from '@renderer/model/AccountStatus';
import type { AccountUser } from '@renderer/model/AccountUser';

interface AccountState {
  status: AccountStatus;
  user: AccountUser | null;
  /** 로그인 진행 중인 공급자 (이메일·비밀번호 로그인 중이면 null) */
  pendingProvider: AuthProvider | null;
  /** 시스템 브라우저에서 로그인을 마치길 기다리는 중 (데스크탑 루프백) */
  isAwaitingBrowser: boolean;
  /** 로그인 창에 보여 줄 한글 안내 (오류·로그인 해제 사유) */
  errorMessage: string | null;
  /**
   * 첫 세션 확인이 끝났는지 (한 번 true가 되면 내려가지 않는다).
   * 시작 실패 뒤 다시 시작(CHECKING)해도 앱 게이트가 본 화면을 내리지 않게 한다 (F12-A)
   */
  hasCheckedSession: boolean;
  /** 로그인 창(모달)이 열려 있는지 (F12-A 지연 로그인) */
  isLoginDialogOpen: boolean;
  /** 로그인 창 위에 보일 맥락 안내 (없으면 null — 기본 부제) */
  loginReason: string | null;
  /** 서버 설정 없음 (끝 상태: 이후 전이를 무시한다) */
  markUnconfigured: () => void;
  beginChecking: () => void;
  /** 로그아웃 상태에서만 시작할 수 있다. 시작했으면 true */
  beginSigningIn: (provider: AuthProvider | null) => boolean;
  setAwaitingBrowser: (isAwaitingBrowser: boolean) => void;
  setSignedIn: (user: AccountUser) => void;
  /** 안내 문구가 있으면 로그인 창을 연다 (인증 만료·다른 탭 로그아웃·시작 실패 등). 명시적 로그아웃은 문구 없이 부른다 */
  setSignedOut: (errorMessage?: string | null) => void;
  /** 로그인 창을 연다. 로그인된 상태·설정 없음이면 무시한다 */
  openLoginDialog: (reason?: string | null) => void;
  /** 로그인 창을 닫는다 (진행 중인 시도의 취소는 AccountService.dismissLoginDialog가 한다) */
  closeLoginDialog: () => void;
}

const IDLE_SIGN_IN = { pendingProvider: null, isAwaitingBrowser: false };
const CLOSED_LOGIN_DIALOG = { isLoginDialogOpen: false, loginReason: null };

export const useAccountStore = create<AccountState>()((set, get) => {
  const isUnconfigured = (): boolean => get().status === AccountStatus.UNCONFIGURED;

  return {
    status: AccountStatus.CHECKING,
    user: null,
    ...IDLE_SIGN_IN,
    errorMessage: null,
    hasCheckedSession: false,
    ...CLOSED_LOGIN_DIALOG,
    markUnconfigured: () =>
      set({
        status: AccountStatus.UNCONFIGURED,
        user: null,
        ...IDLE_SIGN_IN,
        errorMessage: null,
        hasCheckedSession: true,
        ...CLOSED_LOGIN_DIALOG,
      }),
    beginChecking: () => {
      if (isUnconfigured()) {
        return;
      }

      set({ status: AccountStatus.CHECKING, ...IDLE_SIGN_IN, errorMessage: null });
    },
    beginSigningIn: (provider) => {
      if (get().status !== AccountStatus.SIGNED_OUT) {
        return false;
      }

      set({
        status: AccountStatus.SIGNING_IN,
        pendingProvider: provider,
        isAwaitingBrowser: false,
        errorMessage: null,
      });

      return true;
    },
    setAwaitingBrowser: (isAwaitingBrowser) => {
      if (get().status === AccountStatus.SIGNING_IN) {
        set({ isAwaitingBrowser });
      }
    },
    setSignedIn: (user) => {
      if (isUnconfigured()) {
        return;
      }

      // 로그인에 성공하면 로그인 창을 자동으로 닫는다
      set({
        status: AccountStatus.SIGNED_IN,
        user,
        ...IDLE_SIGN_IN,
        errorMessage: null,
        hasCheckedSession: true,
        ...CLOSED_LOGIN_DIALOG,
      });
    },
    setSignedOut: (errorMessage = null) => {
      if (isUnconfigured()) {
        return;
      }

      if (errorMessage === null) {
        set({ status: AccountStatus.SIGNED_OUT, user: null, ...IDLE_SIGN_IN, errorMessage, hasCheckedSession: true });

        return;
      }

      // 이미 열린 창(로그인 실패)은 맥락 안내를 유지하고, 닫혀 있으면 안내 문구와 함께 연다
      const loginReason = get().isLoginDialogOpen ? get().loginReason : null;

      set({
        status: AccountStatus.SIGNED_OUT,
        user: null,
        ...IDLE_SIGN_IN,
        errorMessage,
        hasCheckedSession: true,
        isLoginDialogOpen: true,
        loginReason,
      });
    },
    openLoginDialog: (reason = null) => {
      const { status } = get();

      if (status === AccountStatus.SIGNED_IN || status === AccountStatus.UNCONFIGURED) {
        return;
      }

      set({ isLoginDialogOpen: true, loginReason: reason });
    },
    closeLoginDialog: () => {
      // 본 오류 문구는 다음에 열 때 다시 보이지 않게 지운다 (진행 중이면 취소가 상태를 정리한다)
      const errorMessage = get().status === AccountStatus.SIGNED_OUT ? null : get().errorMessage;

      set({ ...CLOSED_LOGIN_DIALOG, errorMessage });
    },
  };
});
