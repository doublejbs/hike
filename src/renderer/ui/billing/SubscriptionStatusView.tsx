import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

interface Props {
  isLoading: boolean;
  isLoadFailed: boolean;
  isSubscriber: boolean;
  /** 베타 기간 전체 개방 안내 (열려 있지 않으면 null) */
  betaNotice: string | null;
  statusLabel: string | null;
  planLabel: string | null;
  periodText: string | null;
  cardSuffix: string | null;
  /** 카드사 이름 (모르면 '카드') */
  cardLabel: string;
  isRefreshing: boolean;
  onRefresh: () => void;
}

/** 현재 구독 상태: 상태·주기·베타 개방 안내·다음 결제일 또는 종료일·카드사·카드 끝자리, 새로 고침 */
export const SubscriptionStatusView = ({
  isLoading,
  isLoadFailed,
  isSubscriber,
  betaNotice,
  statusLabel,
  planLabel,
  periodText,
  cardSuffix,
  cardLabel,
  isRefreshing,
  onRefresh,
}: Props) => (
  <section className="subscription-status" aria-label="현재 구독 상태" aria-busy={isLoading || isRefreshing}>
    <div className="subscription-status__row">
      <span className="caps subscription-status__caption">현재 상태</span>
      <button
        type="button"
        className="btn btn--sm btn--ghost"
        onClick={onRefresh}
        disabled={isLoading || isRefreshing}
      >
        <IconView name={IconName.REFRESH} size={11} />
        {isRefreshing ? '새로 고치는 중…' : '구독 상태 새로 고침'}
      </button>
    </div>
    {isLoading ? <p className="subscription-status__text">구독 상태를 확인하는 중입니다…</p> : null}
    {isLoadFailed ? (
      <p className="subscription-status__text subscription-status__text--warning" role="alert">
        구독 상태를 불러오지 못했습니다. 그동안은 무료 기능만 쓸 수 있습니다. ‘구독 상태 새로 고침’으로 다시 시도해 주세요.
      </p>
    ) : null}
    {!isLoading && !isLoadFailed ? (
      <div className="subscription-status__body">
        <div className="subscription-status__headline">
          <span className={`chip ${isSubscriber ? 'chip--accent' : ''}`.trim()}>{isSubscriber ? 'Plus' : '무료'}</span>
          <span className="subscription-status__label">
            {statusLabel ? `${statusLabel}${planLabel ? ` · ${planLabel}` : ''}` : '구독하지 않았습니다'}
          </span>
        </div>
        {betaNotice ? <p className="subscription-status__text">{betaNotice}</p> : null}
        {periodText ? <p className="subscription-status__text">{periodText}</p> : null}
        {cardSuffix ? (
          <p className="subscription-status__text subscription-status__card">
            <IconView name={IconName.CARD} size={12} />
            결제 {cardLabel} 끝자리 <span className="num">{cardSuffix}</span>
          </p>
        ) : null}
      </div>
    ) : null}
  </section>
);
