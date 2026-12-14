import { AuthProvider } from '@shared/cloud/AuthProvider';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { BrandMarkView } from '@renderer/ui/shell/BrandMarkView';
import { AppleLogoView } from './AppleLogoView';
import { EmailLoginFormView } from './EmailLoginFormView';
import { hasPrivacyPolicyUrl } from './PrivacyPolicyLink';
import { PROVIDER_CONTINUE_LABELS, PROVIDER_LABELS, PROVIDER_MONOGRAMS } from './ProviderLabel';
import { useLoginDialogState } from './useLoginDialogState';

const TITLE_ID = 'login-dialog-title';
const DESCRIPTION_ID = 'login-dialog-description';

/** 로그인 창 (F12-A): 본 화면 위 모달. 공급자 버튼·진행 표시·취소·오류 안내·개인정보처리방침 */
export const LoginDialogView = () => {
  const {
    isOpen,
    subtitle,
    providers,
    isSigningIn,
    pendingProvider,
    progressText,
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
  } = useLoginDialogState();

  if (!isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        className="modal-dialog login-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        aria-describedby={DESCRIPTION_ID}
        tabIndex={-1}
      >
        <header className="login-dialog__header">
          <div className="account-card__brand">
            <BrandMarkView />
            <span className="account-card__name">TRAIL STUDIO</span>
          </div>
          <button type="button" className="icon-btn" aria-label="로그인 창 닫기" onClick={handleClose}>
            <IconView name={IconName.CLOSE} size={12} />
          </button>
        </header>
        <h2 className="account-card__title" id={TITLE_ID}>
          로그인
        </h2>
        <p className="account-card__subtitle" id={DESCRIPTION_ID}>
          {subtitle}
        </p>
        <div className="login-providers" aria-busy={isSigningIn}>
          {providers.map((provider, index) => (
            <button
              key={provider}
              ref={index === 0 ? firstProviderRef : undefined}
              type="button"
              className={`btn login-provider login-provider--${provider}`}
              disabled={isSigningIn}
              onClick={() => handleSignIn(provider)}
            >
              {provider === AuthProvider.APPLE ? (
                <span className="login-provider__mark login-provider__mark--logo" aria-hidden="true">
                  <AppleLogoView />
                </span>
              ) : (
                <span className="login-provider__mark" aria-hidden="true">
                  {PROVIDER_MONOGRAMS[provider]}
                </span>
              )}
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
                {progressText}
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
        {isPageReloadLogin ? (
          <p className="account-card__note">
            웹에서는 로그인하면 페이지가 새로 열립니다. 그리던 경로는 돌아오면 다시 열립니다.
          </p>
        ) : null}
        <EmailLoginFormView isSigningIn={isSigningIn} />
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
      </div>
    </div>
  );
};
