import { MobileAccountGroupView } from './MobileAccountGroupView';
import { MobileAppInfoGroupView } from './MobileAppInfoGroupView';
import { MobileAttributionGroupView } from './MobileAttributionGroupView';
import { MobileOfflinePacksGroupView } from './MobileOfflinePacksGroupView';
import { MobilePolicyGroupView } from './MobilePolicyGroupView';
import { MobileSubscriptionGroupView } from './MobileSubscriptionGroupView';
import { useMobileOfflinePacksGroupState } from './useMobileOfflinePacksGroupState';
import { useMobileSettingsTabState } from './useMobileSettingsTabState';

/** 설정 탭: 계정(로그인·로그아웃), 구독 상태(읽기 전용 — 결제·외부 결제 안내 없음), 오프라인 지도(F32), 데이터 출처, 정책 링크, 앱 버전 */
export const MobileSettingsTabView = () => {
  const {
    isSignedIn,
    displayName,
    email,
    subscriptionLabel,
    betaNotice,
    attributions,
    hasPrivacyPolicy,
    hasTerms,
    appVersion,
    handleSignIn,
    handleSignOut,
    handleDeleteAccount,
    handleOpenAttribution,
    handleOpenPrivacyPolicy,
    handleOpenTerms,
  } = useMobileSettingsTabState();
  const offlinePacks = useMobileOfflinePacksGroupState();

  return (
    <section className="m-screen" aria-labelledby="m-settings-title">
      <header className="m-header">
        <h1 className="m-header__title" id="m-settings-title">
          설정
        </h1>
      </header>
      <div className="m-screen__body m-settings">
        <MobileAccountGroupView
          isSignedIn={isSignedIn}
          displayName={displayName}
          email={email}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onDeleteAccount={handleDeleteAccount}
        />
        <MobileSubscriptionGroupView subscriptionLabel={subscriptionLabel} betaNotice={betaNotice} />
        <MobileOfflinePacksGroupView
          rows={offlinePacks.rows}
          totalText={offlinePacks.totalText}
          confirmingPackKey={offlinePacks.confirmingPackKey}
          deletingPackKey={offlinePacks.deletingPackKey}
          onRequestDelete={offlinePacks.handleRequestDelete}
          onCancelDelete={offlinePacks.handleCancelDelete}
          onConfirmDelete={offlinePacks.handleConfirmDelete}
        />
        <MobileAttributionGroupView attributions={attributions} onOpenAttribution={handleOpenAttribution} />
        <MobilePolicyGroupView
          hasPrivacyPolicy={hasPrivacyPolicy}
          hasTerms={hasTerms}
          onOpenPrivacyPolicy={handleOpenPrivacyPolicy}
          onOpenTerms={handleOpenTerms}
        />
        <MobileAppInfoGroupView appVersion={appVersion} />
      </div>
    </section>
  );
};
