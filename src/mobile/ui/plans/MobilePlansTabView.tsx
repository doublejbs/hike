import { MobilePlanListView } from './MobilePlanListView';
import { useMobilePlansTabState } from './useMobilePlansTabState';

interface Props {
  onOpenPlan: (planId: string) => void;
}

/** 계획 탭: 머리 + 목록 본문(불러오는 중·빈 목록·실패·목록) */
export const MobilePlansTabView = ({ onOpenPlan }: Props) => {
  const { status, rows, offlineNotice, canRetryOnline, handleRetry, handleOpenLogin } = useMobilePlansTabState();

  return (
    <section className="m-screen" aria-labelledby="m-plans-title">
      <header className="m-header">
        <h1 className="m-header__title" id="m-plans-title">
          계획
        </h1>
      </header>
      <div className="m-screen__body">
        <MobilePlanListView
          status={status}
          rows={rows}
          offlineNotice={offlineNotice}
          canRetryOnline={canRetryOnline}
          onRetry={handleRetry}
          onOpenPlan={onOpenPlan}
          onSignIn={handleOpenLogin}
        />
      </div>
    </section>
  );
};
