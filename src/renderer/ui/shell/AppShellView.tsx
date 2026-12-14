import { SubscriptionView } from '@renderer/ui/billing/SubscriptionView';
import { useSubscriptionFocusRefresh } from '@renderer/ui/billing/useSubscriptionFocusRefresh';
import { ToastStackView } from '@renderer/ui/common/ToastStackView';
import { ExplorePanelView } from '@renderer/ui/explore/ExplorePanelView';
import { InspectorView } from '@renderer/ui/inspector/InspectorView';
import { MapStageView } from '@renderer/ui/map/MapStageView';
import { ProfileDockView } from '@renderer/ui/profile/ProfileDockView';
import { FieldReportComposeDialogView } from '@renderer/ui/report/FieldReportComposeDialogView';
import { PlanShareDialogView } from '@renderer/ui/share/PlanShareDialogView';
import { useLoginDraftRestore } from '@renderer/ui/account/useLoginDraftRestore';
import { usePlanShareLink } from '@renderer/ui/share/usePlanShareLink';
import { StatusBarView } from './StatusBarView';
import { TitleBarView } from './TitleBarView';
import { usePaidWeatherSync } from './usePaidWeatherSync';
import { useShellBootstrap } from './useShellBootstrap';

/** 타이틀바 / 좌측 패널 · 지도 · 인스펙터 / 고도 도크 / 상태바 (세션 확인이 끝나면 로그인 여부와 상관없이 마운트) */
export const AppShellView = () => {
  useShellBootstrap();
  useSubscriptionFocusRefresh();
  usePaidWeatherSync();
  usePlanShareLink();
  useLoginDraftRestore();

  return (
    <div className="app">
      <TitleBarView />
      <div className="app__body">
        <ExplorePanelView />
        <main className="app__center">
          <MapStageView />
          <ProfileDockView />
        </main>
        <InspectorView />
      </div>
      <StatusBarView />
      <ToastStackView />
      <SubscriptionView />
      <FieldReportComposeDialogView />
      <PlanShareDialogView />
    </div>
  );
};
