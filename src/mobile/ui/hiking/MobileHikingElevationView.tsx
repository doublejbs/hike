import type { ElevationChartSample } from '@mobile/util/HikingElevationChart';
import {
  ELEVATION_CHART_HEIGHT,
  ELEVATION_CHART_ID,
  useHikingElevationChartState,
} from './useHikingElevationChartState';

/** 현재 위치 점 반지름 (px) */
const CURRENT_DOT_RADIUS = 3.5;

interface Props {
  /** 경로 전체의 거리–고도 프로파일 */
  profile: ElevationChartSample[];
  /** 현재 진행 거리 (m) — 경로 이탈 중에도 마지막 진행 지점. 위치 전이면 null (진행 표시 없음) */
  distanceAlong: number | null;
}

/**
 * 고도 그래프 (docs/MobileSpec.md 12.9·14.1): 진행 카드(또는 계획 요약) 아래, 지나온 구간은 진한 색·남은 구간은 연한 색 영역,
 * 현재 진행 지점에 세로선과 점(위치 전에는 없음), 왼쪽에 최고·최저 고도. 터치 상호작용은 없다
 */
export const MobileHikingElevationView = ({ profile, distanceAlong }: Props) => {
  const { plotRef, width, chart, ariaLabel, maxElevationText, minElevationText } =
    useHikingElevationChartState(profile, distanceAlong);

  return (
    <section id={ELEVATION_CHART_ID} className="m-hiking-elevation" role="img" aria-label={ariaLabel}>
      <div className="m-hiking-elevation__axis num" aria-hidden="true">
        <span>{maxElevationText}</span>
        <span>{minElevationText}</span>
      </div>
      <div ref={plotRef} className="m-hiking-elevation__plot" aria-hidden="true">
        {chart !== null && (
          <svg
            className="m-hiking-elevation__svg"
            width={width}
            height={ELEVATION_CHART_HEIGHT}
            viewBox={`0 0 ${width} ${ELEVATION_CHART_HEIGHT}`}
          >
            {chart.passedAreaPath !== '' && (
              <path
                className="m-hiking-elevation__area m-hiking-elevation__area--passed"
                d={chart.passedAreaPath}
              />
            )}
            {chart.remainingAreaPath !== '' && (
              <path
                className="m-hiking-elevation__area m-hiking-elevation__area--remaining"
                d={chart.remainingAreaPath}
              />
            )}
            {chart.hasProgress && (
              <>
                <line
                  className="m-hiking-elevation__cursor"
                  x1={chart.currentX}
                  y1={0}
                  x2={chart.currentX}
                  y2={ELEVATION_CHART_HEIGHT}
                />
                <circle
                  className="m-hiking-elevation__dot"
                  cx={chart.currentX}
                  cy={chart.currentY}
                  r={CURRENT_DOT_RADIUS}
                />
              </>
            )}
          </svg>
        )}
      </div>
    </section>
  );
};
