import type { MouseEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { isAppReturnRedirectUrl } from '@shared/cloud/OAuthCallback';
import { cancelSignIn, dismissLoginDialog, signInWithProvider } from '@renderer/cloud/AccountService';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { dropRouteForLogin, keepRouteForLogin } from '@renderer/service/LoginDraftService';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useDialogFocus } from '@renderer/ui/billing/useDialogFocus';
import { openPrivacyPolicy } from './PrivacyPolicyLink';

const DEFAULT_SUBTITLE = '계획·설정·즐겨찾기를 계정에 저장하려면 소셜 계정으로 로그인해 주세요.';

/** 진행 중 안내: 이메일 로그인은 이동이 없고, 소셜 로그인은 브라우저 대기(앱 복귀)와 페이지 이동으로 나뉜다 */
const resolveProgressText = (isEmailSigningIn: boolean, isAwaitingBrowser: boolean): string => {
  if (isEmailSigningIn) {
    return '로그인하는 중입니다…';
  }

  return isAwaitingBrowser
    ? '브라우저에서 로그인을 마치면 자동으로 돌아옵니다.'
    : '로그인 페이지로 이동하는 중입니다…';
};

/** 웹은 로그인이 페이지 이동이다 (앱으로 돌아오는 redirect면 안내를 숨긴다) */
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
  // 공급자 없이 진행 중이면 이메일·비밀번호 로그인이다
  const isEmailSigningIn = isSigningIn && pendingProvider === null;
  const [isPageReloadLogin, setPageReloadLogin] = useState(false);
  // redirect URL은 창을 처음 열 때 한 번만 읽는다 (앱 시작 때 불필요한 IPC를 하지 않게)
  const hasReadRedirectRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstProviderRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  // 플랫폼이 주입한 주소 (웹: ./Privacy.html, 데스크탑: VITE_PUBLIC_SITE_URL 기반). null이면 링크를 숨긴다
  const privacyPolicyUrl = window.hike.getPrivacyPolicyUrl();

  const handleClose = useCallback(() => {
    dropRouteForLogin();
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

  /** 웹은 로그인이 페이지 이동이라, 떠나기 전에 그리던 경로를 보관해 돌아와서 다시 연다 */
  const handleSignIn = async (provider: AuthProvider) => {
    await keepRouteForLogin();
    await signInWithProvider(provider);
  };

  /** 진행 중인 시도만 취소하고 창은 열어 둔다 (다른 공급자로 다시 시도할 수 있게) */
  const handleCancel = () => {
    dropRouteForLogin();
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
    progressText: resolveProgressText(isEmailSigningIn, isAwaitingBrowser),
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
