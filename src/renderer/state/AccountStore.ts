import { create } from 'zustand';
import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { AccountStatus } from '@renderer/model/AccountStatus';
import type { AccountUser } from '@renderer/model/AccountUser';

interface AccountState {
  status: AccountStatus;
  user: AccountUser | null;
  /** 로그인 진행 중인 공급자 */
  pendingProvider: AuthProvider | null;
  /** 시스템 브라우저에서 로그인을 마치길 기다리는 중 (데스크탑 루프백) */
  isAwaitingBrowser: boolean;
  /** 로그인 화면에 보여 줄 한글 안내 */
  errorMessage: string | null;
  /** 서버 설정 없음 (끝 상태: 이후 전이를 무시한다) */
  markUnconfigured: () => void;
  beginChecking: () => void;
  /** 로그아웃 상태에서만 시작할 수 있다. 시작했으면 true */
  beginSigningIn: (provider: AuthProvider) => boolean;
  setAwaitingBrowser: (isAwaitingBrowser: boolean) => void;
  setSignedIn: (user: AccountUser) => void;
  setSignedOut: (errorMessage?: string | null) => void;
}

const IDLE_SIGN_IN = { pendingProvider: null, isAwaitingBrowser: false };

export const useAccountStore = create<AccountState>()((set, get) => {
  const isUnconfigured = (): boolean => get().status === AccountStatus.UNCONFIGURED;

  return {
    status: AccountStatus.CHECKING,
    user: null,
    ...IDLE_SIGN_IN,
    errorMessage: null,
    markUnconfigured: () =>
      set({ status: AccountStatus.UNCONFIGURED, user: null, ...IDLE_SIGN_IN, errorMessage: null }),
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

      set({ status: AccountStatus.SIGNED_IN, user, ...IDLE_SIGN_IN, errorMessage: null });
    },
    setSignedOut: (errorMessage = null) => {
      if (isUnconfigured()) {
        return;
      }

      set({ status: AccountStatus.SIGNED_OUT, user: null, ...IDLE_SIGN_IN, errorMessage });
    },
  };
});
