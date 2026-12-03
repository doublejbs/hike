import { GRADE_BAND_META } from '@renderer/data/ObjectCatalog';
import { GradeBand } from '@renderer/model/GradeBand';
import { LoadState } from '@renderer/model/LoadState';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useUiStore } from '@renderer/state/UiStore';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatDistance, formatDuration, formatElevation } from '@renderer/util/Format';
import { ProfileChartView } from './ProfileChartView';

const BANDS = [GradeBand.GENTLE, GradeBand.MODERATE, GradeBand.STEEP, GradeBand.SEVERE];

/** 하단 고도 프로파일 도크 (접기 가능) */
export const ProfileDockView = () => {
  const isCollapsed = useUiStore((state) => state.isDockCollapsed);
  const toggleDock = useUiStore((state) => state.toggleDock);
  const stats = useRouteStore((state) => state.stats);
  const hasProfile = useRouteStore((state) => state.profile.length >= 2);
  const analysisState = useRouteStore((state) => state.analysisState);

  return (
    <section className={`dock${isCollapsed ? ' dock--collapsed' : ''}`} aria-label="고도 프로파일">
      <header className="dock__header">
        <button
          type="button"
          className="dock__toggle"
          aria-expanded={!isCollapsed}
          onClick={toggleDock}
          title={isCollapsed ? '프로파일 펼치기' : '프로파일 접기'}
        >
          <IconView name={isCollapsed ? IconName.CHEVRON_UP : IconName.CHEVRON_DOWN} size={12} />
          <span className="caps">고도 프로파일</span>
        </button>
        {stats && hasProfile ? (
          <div className="dock__stats num">
            <span>{formatDistance(stats.distance)}</span>
            <span className="dock__stat-up">▲ {formatElevation(stats.ascent)}</span>
            <span className="dock__stat-down">▼ {formatElevation(stats.descent)}</span>
            <span>MAX {formatElevation(stats.maxElevation)}</span>
            <span>{formatDuration(stats.durationSeconds)}</span>
          </div>
        ) : null}
        {analysisState === LoadState.LOADING ? <span className="faint num dock__loading">DEM 샘플링…</span> : null}
        <div className="dock__legend">
          <span className="faint">경사</span>
          {BANDS.map((band) => (
            <span key={band} className="dock__legend-item">
              <span className="dock__swatch" style={{ background: GRADE_BAND_META[band].color }} />
              <span className="num">{GRADE_BAND_META[band].label}</span>
            </span>
          ))}
        </div>
      </header>
      {isCollapsed ? null : (
        <div className="dock__body">
          {analysisState === LoadState.LOADING && !hasProfile ? <div className="progress dock__progress" /> : null}
          {hasProfile ? (
            <ProfileChartView />
          ) : (
            <div className="dock__empty">
              <span className="caps">NO ROUTE</span>
              <span className="faint">경유점을 두 개 이상 찍으면 20 m 간격 DEM 고도 프로파일이 그려집니다. 클릭하면 가상 등산이 그 지점으로 이동합니다.</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
