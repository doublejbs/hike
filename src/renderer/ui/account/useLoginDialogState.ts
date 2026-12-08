import type { MouseEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { isAppReturnRedirectUrl } from '@shared/cloud/OAuthCallback';
import { cancelSignIn, dismissLoginDialog, signInWithProvider } from '@renderer/cloud/AccountService';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useDialogFocus } from '@renderer/ui/billing/useDialogFocus';
import { openPrivacyPolicy } from './PrivacyPolicyLink';

const DEFAULT_SUBTITLE = '계획·설정·즐겨찾기를 계정에 저장하려면 소셜 계정으로 로그인해 주세요.';

/** 웹은 로그인이 페이지 이동이라 저장하지 않은 경로가 사라진다 (앱으로 돌아오는 redirect면 숨긴다) */
const readIsPageReloadLogin = async (): Promise<boolean> => {
  try {
    return !isAppReturnRedirectUrl(await window.hike.getOAuthRedirectUrl());
  } catch {
    return false;
  }
};

/**
 * 로그인 창(F12-A): 열림·맥락 안내·공급자 버튼·진행 중 표시·취소·오류 문구·웹 안내·포커스.
 * 닫기(닫기 버튼·Esc·배경 클릭)는 진행 중인 로그인 시도를 취소한다.
 */
export const useLoginDialogState = () => {
  const isOpen = useAccountStore((state) => state.isLoginDialogOpen);
  const loginReason = useAccountStore((state) => state.loginReason);
  const status = useAccountStore((state) => state.status);
  const pendingProvider = useAccountStore((state) => state.pendingProvider);
  const isAwaitingBrowser = useAccountStore((state) => state.isAwaitingBrowser);
  const errorMessage = useAccountStore((state) => state.errorMessage);
  const providers = CLOUD_CONFIG_RESULT.ok ? CLOUD_CONFIG_RESULT.config.providers : [];
  const isSigningIn = status === AccountStatus.SIGNING_IN;
  const [isPageReloadLogin, setPageReloadLogin] = useState(false);
  // redirect URL은 창을 처음 열 때 한 번만 읽는다 (앱 시작 때 불필요한 IPC를 하지 않게)
  const hasReadRedirectRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstProviderRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  // 플랫폼이 주입한 주소 (웹: 사이트 루트의 Privacy.html — 앱은 /app/, 데스크탑: VITE_PUBLIC_SITE_URL 기반). null이면 링크를 숨긴다
  const privacyPolicyUrl = window.hike.getPrivacyPolicyUrl();

  const handleClose = useCallback(() => {
    dismissLoginDialog();
  }, []);

  // 열리면 첫 공급자 버튼에 포커스, Tab은 창 안에서만, Esc로 닫기, 닫히면 연 요소로 포커스를 돌려준다
  useDialogFocus(isOpen, dialogRef, firstProviderRef, handleClose, true);

  useEffect(() => {
    if (!isOpen || hasReadRedirectRef.current) {
      return undefined;
    }

    let isCancelled = false;

    void readIsPageReloadLogin().then((value) => {
      if (!isCancelled) {
        hasReadRedirectRef.current = true;
        setPageReloadLogin(value);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [isOpen]);

  // 진행 중에는 누른 공급자 버튼이 비활성화되어 포커스를 잃으므로 취소 버튼으로 옮긴다
  useEffect(() => {
    if (isOpen && isSigningIn) {
      cancelButtonRef.current?.focus();
    }
  }, [isOpen, isSigningIn]);

  const handleSignIn = (provider: AuthProvider) => {
    void signInWithProvider(provider);
  };

  /** 진행 중인 시도만 취소하고 창은 열어 둔다 (다른 공급자로 다시 시도할 수 있게) */
  const handleCancel = () => {
    void cancelSignIn();
  };

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      handleClose();
    }
  };

  const handlePrivacyPolicyClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    await openPrivacyPolicy(privacyPolicyUrl, (url) => window.hike.openExternal(url));
  };

  return {
    isOpen,
    subtitle: loginReason ?? DEFAULT_SUBTITLE,
    providers,
    isSigningIn,
    pendingProvider,
    isAwaitingBrowser,
    errorMessage,
    isPageReloadLogin,
    dialogRef,
    firstProviderRef,
    cancelButtonRef,
    privacyPolicyUrl,
    handleSignIn,
    handleCancel,
    handleClose,
    handleBackdropMouseDown,
    handlePrivacyPolicyClick,
  };
};
