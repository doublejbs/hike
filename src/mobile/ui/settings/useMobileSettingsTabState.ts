import { useAccountStore } from '@renderer/state/AccountStore';
import { openAccountDeleteDialog } from '@renderer/cloud/AccountDeleteService';
import { selectEntitlement, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';
import { describeBetaNotice } from '@renderer/ui/billing/SubscriptionDisplay';
import { useDataAttributionState } from '@renderer/ui/shell/useDataAttributionState';
import { signOutAndClearOfflinePacks } from '@mobile/offline/OfflinePackRuntime';
import { SUBSCRIPTION_SIGNED_OUT_LABEL, describeSubscriptionLabel } from '@mobile/util/MobileSubscriptionLabel';

/** 앱 버전 (빌드 시 package.json version) */
const APP_VERSION = __APP_VERSION__;

/** 정책 링크는 부가 기능이라 열지 못해도 화면에 오류를 띄우지 않는다 */
const openLinkQuietly = async (url: string): Promise<void> => {
  try {
    await window.hike.openExternal(url);
  } catch {
    // 검증 실패·시트 열기 실패는 무시한다
  }
};

/** 설정 탭: 계정(비로그인이면 로그인 버튼)·구독 상태(읽기 전용, 비로그인이면 로그인 안내)·데이터 출처·정책 링크·앱 버전 */
export const useMobileSettingsTabState = () => {
  const user = useAccountStore((state) => state.user);
  const { isSignedIn, handleOpenLogin: handleSignIn } = useLoginPromptState();
  const subscriptionLoadState = useSubscriptionStore((state) => state.loadState);
  const isSubscriber = useSubscriptionStore((state) => selectEntitlement(state).isSubscriber);
  const isBetaOpen = useSubscriptionStore((state) => selectEntitlement(state).isBetaOpen);
  const { attributions, handleOpen: handleOpenAttribution } = useDataAttributionState();
  const privacyPolicyUrl = window.hike.getPrivacyPolicyUrl();
  const termsUrl = window.hike.getTermsUrl();

  /** 로그아웃하면 이 기기의 오프라인 지도도 모두 지운다 (docs/MobileSpec.md 17.7) */
  const handleDeleteAccount = () => {
    openAccountDeleteDialog();
  };

  const handleSignOut = () => {
    void signOutAndClearOfflinePacks();
  };

  const handleOpenPrivacyPolicy = () => {
    if (privacyPolicyUrl) {
      void openLinkQuietly(privacyPolicyUrl);
    }
  };

  const handleOpenTerms = () => {
    if (termsUrl) {
      void openLinkQuietly(termsUrl);
    }
  };

  return {
    isSignedIn,
    displayName: user?.displayName ?? null,
    email: user?.email ?? null,
    // 비로그인이면 구독 상태가 없으므로 묶음은 숨기지 않고 로그인 안내를 보인다
    subscriptionLabel: isSignedIn
      ? describeSubscriptionLabel(subscriptionLoadState, isSubscriber)
      : SUBSCRIPTION_SIGNED_OUT_LABEL,
    betaNotice: isSignedIn ? describeBetaNotice(isBetaOpen) : null,
    attributions,
    hasPrivacyPolicy: privacyPolicyUrl !== null,
    hasTerms: termsUrl !== null,
    appVersion: APP_VERSION,
    handleSignIn,
    handleSignOut,
    handleDeleteAccount,
    handleOpenAttribution,
    handleOpenPrivacyPolicy,
    handleOpenTerms,
  };
};
