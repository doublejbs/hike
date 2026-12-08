import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  subscriptionLabel: string;
  /** 베타 기간 전체 개방 안내 (열려 있지 않으면 null) */
  betaNotice: string | null;
}

/** 설정 — 구독 상태 (읽기 전용 — 결제·외부 결제 안내 없음) */
export const MobileSubscriptionGroupView = ({ subscriptionLabel, betaNotice }: Props) => (
  <MobileSettingsGroupView id="m-settings-subscription" title="구독">
    <div className="m-row m-row--static">
      <span className="m-row__primary">{subscriptionLabel}</span>
      {betaNotice ? <span className="m-row__secondary">{betaNotice}</span> : null}
    </div>
  </MobileSettingsGroupView>
);
