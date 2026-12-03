import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { AccountScreenView } from './AccountScreenView';
import { hasPrivacyPolicyUrl } from './PrivacyPolicyLink';
import { PROVIDER_CONTINUE_LABELS, PROVIDER_LABELS, PROVIDER_MONOGRAMS } from './ProviderLabel';
import { useLoginState } from './useLoginState';

/** 세션이 없을 때 보여 주는 로그인 화면 (지도·데이터 요청을 시작하지 않는다) */
export const LoginView = () => {
  const {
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
  } = useLoginState();

  return (
    <AccountScreenView
      title="로그인"
      subtitle="계획·설정·즐겨찾기를 계정에 저장하려면 소셜 계정으로 로그인해 주세요."
    >
      <div className="login-providers" aria-busy={isSigningIn}>
        {providers.map((provider) => (
          <button
            key={provider}
            type="button"
            className={`btn login-provider login-provider--${provider}`}
            disabled={isSigningIn}
            onClick={() => handleSignIn(provider)}
          >
            <span className="login-provider__mark" aria-hidden="true">
              {PROVIDER_MONOGRAMS[provider]}
            </span>
            <span className="login-provider__label">
              {pendingProvider === provider
                ? `${PROVIDER_LABELS[provider]} 로그인 중…`
                : PROVIDER_CONTINUE_LABELS[provider]}
            </span>
          </button>
        ))}
      </div>
      {isSigningIn ? (
        <div className="login-progress" role="status">
          <div className="progress" aria-hidden="true" />
          <div className="login-progress__row">
            <span className="login-progress__text">
              {isAwaitingBrowser
                ? '브라우저에서 로그인을 마치면 자동으로 돌아옵니다.'
                : '로그인 페이지로 이동하는 중입니다…'}
            </span>
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              ref={cancelButtonRef}
              onClick={handleCancel}
            >
              취소
            </button>
          </div>
        </div>
      ) : null}
      {errorMessage && !isSigningIn ? (
        <CalloutView level={ToastLevel.DANGER}>{errorMessage}</CalloutView>
      ) : null}
      <p className="account-card__note">이메일·비밀번호 로그인은 지원하지 않습니다.</p>
      {hasPrivacyPolicyUrl(privacyPolicyUrl) ? (
        <p className="account-card__note">
          <a
            className="account-card__link"
            href={privacyPolicyUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => void handlePrivacyPolicyClick(event)}
          >
            개인정보처리방침
          </a>
        </p>
      ) : null}
    </AccountScreenView>
  );
};
