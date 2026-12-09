import { PLAN_MEMO_MAX_LENGTH, PLAN_NAME_MAX_LENGTH } from '@shared/model/PlanLimits';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { LoadState } from '@renderer/model/LoadState';
import { PaidFeatureLockVariant } from '@renderer/model/PaidFeatureLockVariant';
import { SNAP_RADIUS_METERS } from '@renderer/service/RouteService';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { EmptyStateView } from '@renderer/ui/common/EmptyStateView';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { PlanShareBannerView } from '@renderer/ui/share/PlanShareBannerView';
import { useRouteShareButtonState } from '@renderer/ui/share/useRouteShareButtonState';
import { DaylightCardView } from './DaylightCardView';
import { EscapeSectionView } from './EscapeSectionView';
import { LegTableView } from './LegTableView';
import { RouteKpiGridView } from './RouteKpiGridView';
import { SlopeSectionView } from './SlopeSectionView';
import { TimetableSectionView } from './TimetableSectionView';
import { WaypointListView } from './WaypointListView';
import { useRouteTabState } from './useRouteTabState';

export const RouteTabView = () => {
  const {
    mountain,
    canStartRoute,
    route,
    difficulty,
    schedule,
    isTimetableAvailable,
    daylight,
    daylightIncludesBreaks,
    daylightIsFirstDayBasis,
    canUseFlythrough,
    canUseWeather,
    departureInput,
    handleNameChange,
    handleMemoChange,
    handleDepartureChange,
    handleToggleEditing,
    handleStartFlythrough,
  } = useRouteTabState();
  const { isShareVisible, handleShare } = useRouteShareButtonState();

  if (!mountain) {
    return (
      <EmptyStateView
        title="선택된 산이 없습니다"
        hint={
          canStartRoute ? (
            <>
              <div>지도의 등산로로 바로 경로를 작성하면 가까운 산을 자동으로 고릅니다.</div>
              <div className="button-row">
                <button type="button" className="btn btn--sm" onClick={handleToggleEditing}>
                  <IconView name={IconName.PENCIL} size={12} />
                  경로 작성
                </button>
              </div>
            </>
          ) : (
            '좌측 목록에서 산을 고르거나 지도를 확대해 등산로를 불러오면 경로를 작성할 수 있습니다.'
          )
        }
      />
    );
  }

  const hasRoute = route.profile.length >= 2 && route.stats !== null;

  return (
    <div className="inspector-body">
      <PlanShareBannerView />
      <div className="inspector-section">
        <label className="field">
          <span className="field__label caps">계획 이름</span>
          <input
            className="input"
            value={route.name}
            maxLength={PLAN_NAME_MAX_LENGTH}
            placeholder={`${mountain.name} 산행 계획`}
            onChange={handleNameChange}
            spellCheck={false}
          />
        </label>
        <div className="button-row">
          <button
            type="button"
            className={`btn${route.isEditing ? ' btn--active' : ''}`}
            aria-pressed={route.isEditing}
            disabled={!canStartRoute}
            onClick={handleToggleEditing}
          >
            <IconView name={IconName.PENCIL} size={12} />
            {route.isEditing ? '작성 중' : '경로 작성'}
          </button>
          {canUseFlythrough ? (
            <button type="button" className="btn btn--primary" disabled={!hasRoute} onClick={handleStartFlythrough}>
              <IconView name={IconName.PLAY} size={10} />
              가상 등산
            </button>
          ) : (
            <PaidFeatureLockView feature={PaidFeature.FLYTHROUGH} variant={PaidFeatureLockVariant.INLINE} />
          )}
          {isShareVisible ? (
            <button type="button" className="btn" onClick={handleShare}>
              <IconView name={IconName.LINK} size={12} />
              공유
            </button>
          ) : null}
        </div>
      </div>

      {route.waypoints.length === 0 ? (
        <div className="inspector-section">
          <CalloutView title="경로 작성 방법">
            ‘경로 작성’을 켜고 지도 위 등산로를 클릭하세요. 클릭 지점은 {SNAP_RADIUS_METERS} m 이내의 등산로 노드로
            스냅되고, 경유점 사이는 등산로 최단 경로로 이어집니다.
          </CalloutView>
        </div>
      ) : null}

      {route.analysisState === LoadState.LOADING && !hasRoute ? (
        <div className="inspector-section">
          <SkeletonRowsView rows={4} />
        </div>
      ) : null}

      {hasRoute && route.stats ? (
        <div className="inspector-section">
          <div className="inspector-section__header">
            <span className="caps">경로 분석</span>
            {route.analysisState === LoadState.LOADING ? <span className="faint num">고도 샘플링…</span> : null}
          </div>
          <RouteKpiGridView stats={route.stats} difficulty={difficulty} maxSacScale={route.maxSacScale} />
        </div>
      ) : null}

      {route.waypoints.length > 0 ? (
        <div className="inspector-section">
          <div className="inspector-section__header">
            <span className="caps">경유점</span>
            <span className="faint num">{route.waypoints.length}</span>
          </div>
          <WaypointListView waypoints={route.waypoints} distances={route.waypointDistances} />
        </div>
      ) : null}

      {route.legStats.length > 0 ? (
        <div className="inspector-section">
          <div className="inspector-section__header">
            <span className="caps">구간</span>
          </div>
          <LegTableView legStats={route.legStats} />
        </div>
      ) : null}

      <SlopeSectionView />

      <TimetableSectionView schedule={schedule} isTimetableAvailable={isTimetableAvailable} />

      <EscapeSectionView />

      <div className="inspector-section">
        <div className="inspector-section__header">
          <span className="caps">일정 · 일조</span>
        </div>
        <label className="field">
          <span className="field__label caps">출발 일시</span>
          <input className="input" type="datetime-local" value={departureInput} onChange={handleDepartureChange} />
        </label>
        {!canUseWeather ? (
          <PaidFeatureLockView feature={PaidFeature.WEATHER} variant={PaidFeatureLockVariant.INLINE} />
        ) : daylight ? (
          <DaylightCardView
            daylight={daylight}
            includesBreaks={daylightIncludesBreaks}
            isFirstDayBasis={daylightIsFirstDayBasis}
          />
        ) : (
          <div className="faint inspector-note">경로를 만들면 예상 하산 시각과 일몰 여유를 계산합니다.</div>
        )}
      </div>

      <div className="inspector-section">
        <label className="field">
          <span className="field__label caps">메모</span>
          <textarea
            className="input"
            value={route.memo}
            maxLength={PLAN_MEMO_MAX_LENGTH}
            rows={3}
            placeholder="준비물, 들머리 교통, 통제 구간 확인 등"
            onChange={handleMemoChange}
          />
        </label>
      </div>
    </div>
  );
};
