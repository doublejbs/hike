import { MapOverlayVariant } from '@renderer/model/MapOverlayVariant';
import { SubscriptionView } from '@renderer/ui/billing/SubscriptionView';
import { useSubscriptionFocusRefresh } from '@renderer/ui/billing/useSubscriptionFocusRefresh';
import { ToastStackView } from '@renderer/ui/common/ToastStackView';
import { MapStageView } from '@renderer/ui/map/MapStageView';
import { DataAttributionView } from '@renderer/ui/shell/DataAttributionView';
import { useShellBootstrap } from '@renderer/ui/shell/useShellBootstrap';
import { useLoginDraftRestore } from '@renderer/ui/account/useLoginDraftRestore';
import { usePlanShareLink } from '@renderer/ui/share/usePlanShareLink';
import { CompactBannerView } from './CompactBannerView';
import { CompactTopBarView } from './CompactTopBarView';
import { CourseSheetView } from './CourseSheetView';

/** 좁은 화면 본 화면 (F33): 위쪽 줄 / PC 안내 배너 / 지도 / 아래 시트(인기 코스·코스 요약) / 출처 */
export const CompactShellView = () => {
  useShellBootstrap();
  useSubscriptionFocusRefresh();
  usePlanShareLink();
  useLoginDraftRestore();

  return (
    <div className="compact-app">
      <CompactTopBarView />
      <CompactBannerView />
      <main className="compact-app__map">
        <MapStageView variant={MapOverlayVariant.COMPACT} />
      </main>
      <CourseSheetView />
      <footer className="compact-app__attribution">
        <DataAttributionView />
      </footer>
      <ToastStackView />
      <SubscriptionView />
    </div>
  );
};
