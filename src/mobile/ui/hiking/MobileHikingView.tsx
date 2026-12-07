import type { RoutePlan } from '@shared/model/RoutePlan';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import type { HikingDevicePorts } from '@mobile/port/HikingDevicePorts';
import { MobileHikingBannersView } from './MobileHikingBannersView';
import { MobileHikingElevationView } from './MobileHikingElevationView';
import { MobileHikingEndConfirmView } from './MobileHikingEndConfirmView';
import { MobileHikingFooterView } from './MobileHikingFooterView';
import { MobileHikingLocationNoticeView } from './MobileHikingLocationNoticeView';
import { MobileHikingMapView } from './MobileHikingMapView';
import { MobileHikingProgressCardView } from './MobileHikingProgressCardView';
import { MobileOffRouteThresholdSheetView } from './MobileOffRouteThresholdSheetView';
import { useHikingBottomStackState } from './useHikingBottomStackState';
import { useMobileHikingViewState } from './useMobileHikingViewState';

interface Props {
  /** 산행 시작 때 고정한 계획 */
  plan: RoutePlan;
  ports: HikingDevicePorts;
  /** 열린 창 (셸이 관리 — Android 뒤로 버튼이 닫거나 종료 확인을 연다) */
  overlay: HikingOverlay;
  onRequestEnd: () => void;
  onOpenThresholdSheet: () => void;
  onCloseOverlay: () => void;
  onConfirmEnd: () => void;
}

/**
 * 산행 화면 (docs/MobileSpec.md 12.6·12.9): 전체 화면 지도 아래쪽에 정보를 한 덩어리로 쌓는다
 * (위에서 아래로 배너 → 위치 안내 → 진행 카드 → 고도 그래프 → 이탈 기준·산행 종료).
 * 지도 버튼은 덩어리 바로 위 오른쪽, 지도의 따라가기 중심은 가리지 않는 위쪽 영역의 가운데.
 * 덩어리 높이는 화면 높이의 70%까지 — 넘치면 버튼을 뺀 정보 부분만 스크롤한다.
 * 탭 바는 셸이 숨긴다. 이 화면이 내려가면 위치 감시·화면 꺼짐 방지가 모두 꺼진다.
 */
export const MobileHikingView = ({
  plan,
  ports,
  overlay,
  onRequestEnd,
  onOpenThresholdSheet,
  onCloseOverlay,
  onConfirmEnd,
}: Props) => {
  const {
    card,
    isCardVisible,
    isElevationChartOpen,
    elevationChart,
    banners,
    locationNotice,
    mapViewState,
    hasFix,
    thresholdMeters,
    handleRetryPermission,
    handleSelectThreshold,
    handleUserPan,
    handleFollowMe,
    handleToggleHeadingUp,
    handleToggleElevationChart,
  } = useMobileHikingViewState(plan, ports);
  const { stackRef, stackHeight, stackStyle } = useHikingBottomStackState();

  return (
    <section className="m-hiking" aria-label={`${plan.name} 산행`} style={stackStyle}>
      <MobileHikingMapView
        path={plan.path}
        viewState={mapViewState}
        bottomInset={stackHeight}
        hasFix={hasFix}
        onUserPan={handleUserPan}
        onFollowMe={handleFollowMe}
        onToggleHeadingUp={handleToggleHeadingUp}
      />
      <div className="m-hiking-stack" ref={stackRef}>
        <div className="m-hiking-stack__info">
          <MobileHikingBannersView banners={banners} />
          {locationNotice !== null && (
            <MobileHikingLocationNoticeView
              message={locationNotice.message}
              onRetry={locationNotice.canRetry ? handleRetryPermission : null}
            />
          )}
          {isCardVisible && (
            <MobileHikingProgressCardView
              card={card}
              isElevationChartOpen={isElevationChartOpen}
              onToggleElevationChart={handleToggleElevationChart}
            />
          )}
          {elevationChart !== null && (
            <MobileHikingElevationView
              profile={elevationChart.profile}
              distanceAlong={elevationChart.distanceAlong}
            />
          )}
        </div>
        <MobileHikingFooterView
          thresholdMeters={thresholdMeters}
          onRequestEnd={onRequestEnd}
          onOpenThresholdSheet={onOpenThresholdSheet}
        />
      </div>
      {overlay === HikingOverlay.END_CONFIRM && (
        <MobileHikingEndConfirmView onCancel={onCloseOverlay} onConfirm={onConfirmEnd} />
      )}
      {overlay === HikingOverlay.THRESHOLD_SHEET && (
        <MobileOffRouteThresholdSheetView
          thresholdMeters={thresholdMeters}
          onSelect={handleSelectThreshold}
          onClose={onCloseOverlay}
        />
      )}
    </section>
  );
};
