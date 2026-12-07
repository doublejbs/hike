import type { RoutePlan } from '@shared/model/RoutePlan';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import type { HikingDevicePorts } from '@mobile/port/HikingDevicePorts';
import { MobileHikingBannersView } from './MobileHikingBannersView';
import { MobileHikingEndConfirmView } from './MobileHikingEndConfirmView';
import { MobileHikingFooterView } from './MobileHikingFooterView';
import { MobileHikingLocationNoticeView } from './MobileHikingLocationNoticeView';
import { MobileHikingMapView } from './MobileHikingMapView';
import { MobileHikingProgressCardView } from './MobileHikingProgressCardView';
import { MobileOffRouteThresholdSheetView } from './MobileOffRouteThresholdSheetView';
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
 * 산행 화면 (docs/MobileSpec.md 12.6): 전체 화면 지도 위에 배너·진행 카드(위), 지도 버튼(오른쪽), 이탈 기준·산행 종료(아래).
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
  } = useMobileHikingViewState(plan, ports);

  return (
    <section className="m-hiking" aria-label={`${plan.name} 산행`}>
      <MobileHikingMapView
        path={plan.path}
        viewState={mapViewState}
        hasFix={hasFix}
        onUserPan={handleUserPan}
        onFollowMe={handleFollowMe}
        onToggleHeadingUp={handleToggleHeadingUp}
      />
      <div className="m-hiking__top">
        <MobileHikingBannersView banners={banners} />
        {locationNotice !== null && (
          <MobileHikingLocationNoticeView
            message={locationNotice.message}
            onRetry={locationNotice.canRetry ? handleRetryPermission : null}
          />
        )}
        {isCardVisible && <MobileHikingProgressCardView card={card} />}
      </div>
      <MobileHikingFooterView
        thresholdMeters={thresholdMeters}
        onRequestEnd={onRequestEnd}
        onOpenThresholdSheet={onOpenThresholdSheet}
      />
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
