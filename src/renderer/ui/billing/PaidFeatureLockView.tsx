import { IS_BETA_PROMOTED } from '@shared/billing/BetaPromotion';
import type { PaidFeature } from '@shared/billing/PaidFeature';
import { PaidFeatureLockVariant } from '@renderer/model/PaidFeatureLockVariant';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS, SIGNED_OUT_BETA_NOTE, SIGNED_OUT_NOTE } from './SubscriptionDisplay';
import { usePaidFeature } from './usePaidFeature';

interface Props {
  feature: PaidFeature;
  variant?: PaidFeatureLockVariant;
  /** INLINE 버튼에 더할 클래스 (자리의 버튼 모양에 맞춘다) */
  className?: string;
}

/** 잠긴 유료 기능 자리: "Plus 전용" 안내와 구독 화면 열기 버튼 (비로그인이면 로그인 창) */
export const PaidFeatureLockView = ({
  feature,
  variant = PaidFeatureLockVariant.PANEL,
  className = '',
}: Props) => {
  const {
    isSignedOut,
    isLoadFailed,
    isChecking,
    openButtonLabel,
    openActionLabel,
    handleOpenSubscription,
    handleRetry,
  } = usePaidFeature(feature);
  const label = PAID_FEATURE_LABELS[feature];

  if (variant === PaidFeatureLockVariant.INLINE) {
    return (
      <button
        type="button"
        className={`btn btn--sm paid-lock-button ${className}`.trim()}
        aria-label={`${label} — Plus 전용. ${openActionLabel}`}
        onClick={handleOpenSubscription}
      >
        <IconView name={IconName.LOCK} size={11} />
        {label}
        <span className="paid-lock-button__badge" aria-hidden="true">
          Plus
        </span>
      </button>
    );
  }

  return (
    <section className="paid-lock" aria-label={`${label} — Plus 전용`}>
      <div className="paid-lock__header">
        <IconView name={IconName.LOCK} size={13} />
        <span className="paid-lock__title">{label}</span>
        <span className="chip chip--accent">Plus 전용</span>
      </div>
      <p className="paid-lock__text">{PAID_FEATURE_DESCRIPTIONS[feature]}</p>
      {isSignedOut ? (
        <p className="paid-lock__note">{IS_BETA_PROMOTED ? SIGNED_OUT_BETA_NOTE : SIGNED_OUT_NOTE}</p>
      ) : null}
      {isLoadFailed ? (
        <p className="paid-lock__note" role="status">
          구독 상태를 불러오지 못해 잠가 두었습니다.{' '}
          <button type="button" className="paid-lock__retry" onClick={handleRetry}>
            다시 시도
          </button>
        </p>
      ) : null}
      {isChecking ? (
        <p className="paid-lock__note" role="status">
          구독 상태를 확인하는 중입니다…
        </p>
      ) : null}
      <div>
        <button type="button" className="btn btn--sm btn--primary" onClick={handleOpenSubscription}>
          {openButtonLabel}
        </button>
      </div>
    </section>
  );
};
