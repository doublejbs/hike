import type { MouseEvent } from 'react';
import { useEffect, useRef } from 'react';
import type { AuthProvider } from '@shared/cloud/AuthProvider';
import { cancelSignIn, signInWithProvider } from '@renderer/cloud/AccountService';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import { openPrivacyPolicy } from './PrivacyPolicyLink';

/** 로그인 화면: 공급자 버튼·진행 중 표시·취소·오류 문구 */
export const useLoginState = () => {
  const status = useAccountStore((state) => state.status);
  const pendingProvider = useAccountStore((state) => state.pendingProvider);
  const isAwaitingBrowser = useAccountStore((state) => state.isAwaitingBrowser);
  const errorMessage = useAccountStore((state) => state.errorMessage);
  const providers = CLOUD_CONFIG_RESULT.ok ? CLOUD_CONFIG_RESULT.config.providers : [];
  const isSigningIn = status === AccountStatus.SIGNING_IN;
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  // 플랫폼이 주입한 주소 (웹: ./Privacy.html, 데스크탑: VITE_PUBLIC_SITE_URL 기반). null이면 링크를 숨긴다
  const privacyPolicyUrl = window.hike.getPrivacyPolicyUrl();

  // 진행 중에는 누른 공급자 버튼이 비활성화되어 포커스를 잃으므로 취소 버튼으로 옮긴다
  useEffect(() => {
    if (isSigningIn) {
      cancelButtonRef.current?.focus();
    }
  }, [isSigningIn]);

  const handleSignIn = (provider: AuthProvider) => {
    void signInWithProvider(provider);
  };

  const handleCancel = () => {
    void cancelSignIn();
  };

  const handlePrivacyPolicyClick = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    await openPrivacyPolicy(privacyPolicyUrl, (url) => window.hike.openExternal(url));
  };

  return {
    providers,
    isSigningIn,
    pendingProvider,
    isAwaitingBrowser,
    errorMessage,
    cancelButtonRef,
    handleSignIn,
    handleCancel,
    privacyPolicyUrl,
    handlePrivacyPolicyClick,
  };
};
