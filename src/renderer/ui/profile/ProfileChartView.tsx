import { classifyGrade } from '@renderer/util/ProfileMath';
import { GRADE_BAND_META } from '@renderer/data/ObjectCatalog';
import { formatClock, formatDistance, formatElevation, formatSignedGrade } from '@renderer/util/Format';
import { CHART_MARGIN } from './ProfileChartGeometry';
import { ProfilePlayheadView } from './ProfilePlayheadView';
import { useProfileChartState } from './useProfileChartState';

const TOOLTIP_WIDTH = 148;

const formatKmTick = (km: number): string => (Number.isInteger(km) ? `${km}` : km.toFixed(1));

/** 손으로 그린 반응형 SVG 고도 프로파일 */
export const ProfileChartView = () => {
  const { containerRef, geometry, hover, hoverEta, waypointDistances, handlePointerMove, handlePointerLeave, handleClick } =
    useProfileChartState();
  const hoverX = hover && geometry ? geometry.toX(hover.distance) : 0;
  const hoverY = hover && geometry ? geometry.toY(hover.elevation) : 0;
  const tooltipLeft = geometry ? Math.min(geometry.width - TOOLTIP_WIDTH - 4, Math.max(4, hoverX + 10)) : 0;

  return (
    <div className="profile-chart" ref={containerRef}>
      {geometry ? (
        <svg width={geometry.width} height={geometry.height} className="profile-chart__svg" role="img" aria-label="고도 프로파일">
          {geometry.yTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line
                x1={CHART_MARGIN.left}
                x2={geometry.width - CHART_MARGIN.right}
                y1={geometry.toY(tick)}
                y2={geometry.toY(tick)}
                className="profile-chart__grid"
              />
              <text x={CHART_MARGIN.left - 6} y={geometry.toY(tick)} className="profile-chart__tick profile-chart__tick--y">
                {Math.round(tick)}
              </text>
            </g>
          ))}
          {geometry.xTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line
                x1={geometry.toX(tick * 1000)}
                x2={geometry.toX(tick * 1000)}
                y1={CHART_MARGIN.top + geometry.innerHeight}
                y2={CHART_MARGIN.top + geometry.innerHeight + 3}
                className="profile-chart__axis"
              />
              <text
                x={geometry.toX(tick * 1000)}
                y={geometry.height - 5}
                className="profile-chart__tick profile-chart__tick--x"
              >
                {formatKmTick(tick)}
              </text>
            </g>
          ))}
          <text x={geometry.width - CHART_MARGIN.right} y={geometry.height - 5} className="profile-chart__tick profile-chart__unit">
            km
          </text>
          <text x={4} y={CHART_MARGIN.top - 4} className="profile-chart__tick profile-chart__unit profile-chart__unit--y">
            m
          </text>
          <line
            x1={CHART_MARGIN.left}
            x2={geometry.width - CHART_MARGIN.right}
            y1={CHART_MARGIN.top + geometry.innerHeight}
            y2={CHART_MARGIN.top + geometry.innerHeight}
            className="profile-chart__axis"
          />
          <path d={geometry.areaPath} className="profile-chart__area" />
          {geometry.segments.map((segment, index) => (
            <path key={index} d={segment.d} stroke={segment.color} className="profile-chart__line" />
          ))}
          {waypointDistances.map((distance, index) => {
            const x = geometry.toX(distance);

            return (
              <g key={`wp-${index}`} className="profile-chart__waypoint">
                <line x1={x} x2={x} y1={CHART_MARGIN.top} y2={CHART_MARGIN.top + geometry.innerHeight} />
                <rect x={x - 7} y={CHART_MARGIN.top - 12} width={14} height={12} rx={1} />
                <text x={x} y={CHART_MARGIN.top - 3}>
                  {index + 1}
                </text>
              </g>
            );
          })}
          <ProfilePlayheadView geometry={geometry} />
          {hover ? (
            <g className="profile-chart__crosshair" pointerEvents="none">
              <line x1={hoverX} x2={hoverX} y1={CHART_MARGIN.top} y2={CHART_MARGIN.top + geometry.innerHeight} />
              <line x1={CHART_MARGIN.left} x2={geometry.width - CHART_MARGIN.right} y1={hoverY} y2={hoverY} />
              <circle cx={hoverX} cy={hoverY} r={3.5} />
            </g>
          ) : null}
          <rect
            x={CHART_MARGIN.left}
            y={0}
            width={geometry.innerWidth}
            height={geometry.height}
            className="profile-chart__hit"
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            onClick={handleClick}
          />
        </svg>
      ) : null}
      {hover && geometry ? (
        <div className="profile-tooltip" style={{ left: tooltipLeft, width: TOOLTIP_WIDTH }}>
          <div className="profile-tooltip__row">
            <span>거리</span>
            <span className="num">{formatDistance(hover.distance)}</span>
          </div>
          <div className="profile-tooltip__row">
            <span>고도</span>
            <span className="num">{formatElevation(hover.elevation)}</span>
          </div>
          <div className="profile-tooltip__row">
            <span>경사</span>
            <span className="num" style={{ color: GRADE_BAND_META[classifyGrade(hover.grade)].color }}>
              {formatSignedGrade(hover.grade)}
            </span>
          </div>
          <div className="profile-tooltip__row">
            <span>도착 예상</span>
            <span className="num">{hoverEta ? formatClock(hoverEta) : '—'}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
};
