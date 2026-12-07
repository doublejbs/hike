import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  subscriptionLabel: string;
}

/** 설정 — 구독 상태 (읽기 전용 — 결제·외부 결제 안내 없음) */
export const MobileSubscriptionGroupView = ({ subscriptionLabel }: Props) => (
  <MobileSettingsGroupView id="m-settings-subscription" title="구독">
    <div className="m-row m-row--static">
      <span className="m-row__primary">{subscriptionLabel}</span>
    </div>
  </MobileSettingsGroupView>
);
