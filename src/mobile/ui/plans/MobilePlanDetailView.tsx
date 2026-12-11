import type { RoutePlan } from '@shared/model/RoutePlan';
import { HikingBottomCard } from '@mobile/model/HikingBottomCard';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import type { HikingDevicePorts } from '@mobile/port/HikingDevicePorts';
import { MobileFieldReportComposeSheetView } from '@mobile/ui/hiking/MobileFieldReportComposeSheetView';
import { MobileFieldReportDetailSheetView } from '@mobile/ui/hiking/MobileFieldReportDetailSheetView';
import { MobileFieldReportPickerView } from '@mobile/ui/hiking/MobileFieldReportPickerView';
import { MobileHikingBannersView } from '@mobile/ui/hiking/MobileHikingBannersView';
import { MobileHikingElevationView } from '@mobile/ui/hiking/MobileHikingElevationView';
import { MobileHikingFooterView } from '@mobile/ui/hiking/MobileHikingFooterView';
import { MobileHikingLocationNoticeView } from '@mobile/ui/hiking/MobileHikingLocationNoticeView';
import { MobileHikingMapView } from '@mobile/ui/hiking/MobileHikingMapView';
import { MobileHikingPeekView } from '@mobile/ui/hiking/MobileHikingPeekView';
import { MobileHikingProgressCardView } from '@mobile/ui/hiking/MobileHikingProgressCardView';
import { MobileOfflinePackSheetView } from '@mobile/ui/hiking/MobileOfflinePackSheetView';
import { MobileOffRouteThresholdSheetView } from '@mobile/ui/hiking/MobileOffRouteThresholdSheetView';
import { useHikingBaseMapState } from '@mobile/ui/hiking/useHikingBaseMapState';
import { useHikingBottomStackState } from '@mobile/ui/hiking/useHikingBottomStackState';
import { useHikingSheetState } from '@mobile/ui/hiking/useHikingSheetState';
import { useMobileOfflinePackState } from '@mobile/ui/hiking/useMobileOfflinePackState';
import { useMobileFieldReportState } from '@mobile/ui/hiking/useMobileFieldReportState';
import { useMobileHikingViewState } from '@mobile/ui/hiking/useMobileHikingViewState';
import { MobilePlanDetailHeaderView } from './MobilePlanDetailHeaderView';
import { MobilePlanSummaryCardView } from './MobilePlanSummaryCardView';
import { useMobilePlanDetailState } from './useMobilePlanDetailState';

interface Props {
  plan: RoutePlan;
  ports: HikingDevicePorts;
  /** 열린 창 (셸이 관리 — Android 뒤로 버튼이 닫는다) */
  overlay: HikingOverlay;
  onBack: () => void;
  onOpenThresholdSheet: () => void;
  /** 오프라인 팩 시트 열기 (F32) */
  onOpenOfflinePackSheet: () => void;
  onCloseOverlay: () => void;
}

/**
 * 계획 상세 = 현재 위치 화면 (docs/MobileSpec.md 12.6·12.9·14): 전체 화면 지도, 왼쪽 위에 "‹ 목록"·계획 이름,
 * 이탈·일몰 배너는 머리 아래에 띄운다. 아래쪽은 지도 앱처럼 하단 시트(14.2): 접힌 상태는 손잡이·핵심 수치 한 줄·버튼 줄,
 * 머리를 누르거나 위로 끌면 진행 카드(또는 계획 요약)·고도 그래프까지 펼친다. 지도 버튼은 시트 바로 위 오른쪽,
 * 지도의 따라가기 중심은 가리지 않는 영역의 가운데. 시트 높이는 화면 높이의 70%까지 — 넘치면 펼친 정보 부분만 스크롤한다.
 * 현장 제보(16): 지도 마커 → 제보 시트, 하단 "제보" → 작성 시트(십자선 모드로 위치를 다시 고를 수 있다).
 * 오프라인 팩(17): 하단 "오프라인 저장" → 받기 확인·진행률·다시 받기·삭제 시트, 오프라인이면 일반 지도 + 안내 배너.
 * 탭 바는 셸이 숨긴다. 이 화면이 내려가면(목록으로·다른 탭으로) 위치 감시·화면 꺼짐 방지가 모두 꺼진다.
 */
export const MobilePlanDetailView = ({
  plan,
  ports,
  overlay,
  onBack,
  onOpenThresholdSheet,
  onOpenOfflinePackSheet,
  onCloseOverlay,
}: Props) => {
  const {
    card,
    bottomCard,
    summaryStatusText,
    hasElevationChart,
    isElevationChartOpen,
    elevationChart,
    banners,
    isOnline,
    locationNotice,
    mapViewState,
    viewModeButton,
    hasFix,
    thresholdMeters,
    handleRetryPermission,
    handleSelectThreshold,
    handleUserPan,
    handleFollowMe,
    handleToggleHeadingUp,
    handleToggleViewMode,
    handleToggleElevationChart,
  } = useMobileHikingViewState(plan, ports);
  const { summary, isExporting, handleExportGpx } = useMobilePlanDetailState(plan);
  const { stackRef, stackHeight, stackStyle } = useHikingBottomStackState();
  const sheet = useHikingSheetState();
  const report = useMobileFieldReportState(mapViewState.fix);
  const baseMap = useHikingBaseMapState(isOnline, report.handleMapReady);
  const offlinePack = useMobileOfflinePackState(plan, onOpenOfflinePackSheet, onCloseOverlay);

  return (
    <section className="m-hiking" aria-labelledby="m-plan-detail-title" style={stackStyle}>
      <MobileHikingMapView
        path={plan.path}
        viewState={mapViewState}
        viewModeButton={viewModeButton}
        bottomInset={stackHeight}
        hasFix={hasFix}
        onUserPan={handleUserPan}
        onFollowMe={handleFollowMe}
        onToggleHeadingUp={handleToggleHeadingUp}
        onToggleViewMode={handleToggleViewMode}
        onMapReady={baseMap.handleMapReady}
      />
      <MobilePlanDetailHeaderView planName={plan.name} onBack={onBack} />
      <MobileHikingBannersView banners={banners} />
      <div className={`m-hiking-sheet${sheet.isExpanded ? ' m-hiking-sheet--expanded' : ''}`} ref={stackRef}>
        <div
          className="m-hiking-sheet__head"
          onPointerDown={sheet.handlePointerDown}
          onPointerUp={sheet.handlePointerUp}
          onPointerCancel={sheet.handlePointerCancel}
        >
          <button
            type="button"
            className="m-hiking-sheet__handle"
            aria-expanded={sheet.isExpanded}
            aria-controls="m-hiking-sheet-detail"
            aria-label={sheet.isExpanded ? '자세한 정보 접기' : '자세한 정보 펼치기'}
            onClick={sheet.handleHandleClick}
          />
          {!sheet.isExpanded && (
            <MobileHikingPeekView
              card={bottomCard === HikingBottomCard.PROGRESS ? card : null}
              summary={summary}
              statusText={summaryStatusText}
            />
          )}
        </div>
        {locationNotice !== null && (
          <MobileHikingLocationNoticeView
            message={locationNotice.message}
            onRetry={locationNotice.canRetry ? handleRetryPermission : null}
          />
        )}
        <MobileHikingFooterView
          thresholdMeters={thresholdMeters}
          isExporting={isExporting}
          onOpenThresholdSheet={onOpenThresholdSheet}
          onExportGpx={handleExportGpx}
          isReportEnabled={report.isReportEnabled}
          onStartReport={report.handleStartReport}
          offlinePackButton={offlinePack.button}
          onPressOfflinePack={offlinePack.handlePress}
        />
        {sheet.isExpanded && (
          <div className="m-hiking-sheet__detail" id="m-hiking-sheet-detail">
            {bottomCard === HikingBottomCard.PROGRESS ? (
              <MobileHikingProgressCardView
                card={card}
                isElevationChartOpen={isElevationChartOpen}
                onToggleElevationChart={handleToggleElevationChart}
              />
            ) : (
              <MobilePlanSummaryCardView
                summary={summary}
                statusText={summaryStatusText}
                isElevationChartOpen={isElevationChartOpen}
                hasElevationChart={hasElevationChart}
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
        )}
      </div>
      {overlay === HikingOverlay.THRESHOLD_SHEET && (
        <MobileOffRouteThresholdSheetView
          thresholdMeters={thresholdMeters}
          onSelect={handleSelectThreshold}
          onClose={onCloseOverlay}
        />
      )}
      {overlay === HikingOverlay.OFFLINE_PACK_SHEET && (
        <MobileOfflinePackSheetView
          mode={offlinePack.sheet.mode}
          confirmText={offlinePack.sheet.confirmText}
          sizeText={offlinePack.sheet.sizeText}
          canRedownload={offlinePack.sheet.canRedownload}
          isDeleting={offlinePack.sheet.isDeleting}
          onConfirmDownload={offlinePack.handleConfirmDownload}
          onRedownload={offlinePack.handleRedownload}
          onRequestDelete={offlinePack.handleRequestDelete}
          onCancelDelete={offlinePack.handleCancelDelete}
          onConfirmDelete={offlinePack.handleConfirmDelete}
          onClose={onCloseOverlay}
        />
      )}
      {report.isPicking && (
        <MobileFieldReportPickerView
          canConfirm={report.canConfirmPick}
          onConfirm={report.handleConfirmPick}
          onCancel={report.handleCancelPick}
        />
      )}
      <MobileFieldReportComposeSheetView pointSourceLabel={report.pointSourceLabel} />
      {report.selectedReport !== null && (
        <MobileFieldReportDetailSheetView
          key={report.selectedReport.id}
          report={report.selectedReport}
          onClose={report.handleCloseDetail}
        />
      )}
    </section>
  );
};
