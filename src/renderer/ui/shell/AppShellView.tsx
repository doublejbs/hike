import { SubscriptionView } from '@renderer/ui/billing/SubscriptionView';
import { useSubscriptionFocusRefresh } from '@renderer/ui/billing/useSubscriptionFocusRefresh';
import { ToastStackView } from '@renderer/ui/common/ToastStackView';
import { ExplorePanelView } from '@renderer/ui/explore/ExplorePanelView';
import { InspectorView } from '@renderer/ui/inspector/InspectorView';
import { MapStageView } from '@renderer/ui/map/MapStageView';
import { ProfileDockView } from '@renderer/ui/profile/ProfileDockView';
import { StatusBarView } from './StatusBarView';
import { TitleBarView } from './TitleBarView';
import { usePaidWeatherSync } from './usePaidWeatherSync';
import { useShellBootstrap } from './useShellBootstrap';

/** 타이틀바 / 좌측 패널 · 지도 · 인스펙터 / 고도 도크 / 상태바 (로그인한 뒤에만 마운트) */
export const AppShellView = () => {
  useShellBootstrap();
  useSubscriptionFocusRefresh();
  usePaidWeatherSync();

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
    </div>
  );
};
