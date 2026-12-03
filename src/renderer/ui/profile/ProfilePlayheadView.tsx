import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import type { ChartGeometry } from './ProfileChartGeometry';
import { CHART_MARGIN } from './ProfileChartGeometry';

interface Props {
  geometry: ChartGeometry;
}

/** 가상 등산 현재 위치 플레이헤드 (매 프레임 갱신되므로 별도 컴포넌트로 분리) */
export const ProfilePlayheadView = ({ geometry }: Props) => {
  const isActive = useFlythroughStore((state) => state.isActive);
  const distance = useFlythroughStore((state) => state.distance);

  if (!isActive) {
    return null;
  }

  const x = geometry.toX(Math.min(distance, geometry.maxDistance));
  const bottom = CHART_MARGIN.top + geometry.innerHeight;

  return (
    <g className="profile-playhead" pointerEvents="none">
      <rect x={CHART_MARGIN.left} y={CHART_MARGIN.top} width={Math.max(0, x - CHART_MARGIN.left)} height={geometry.innerHeight} className="profile-playhead__done" />
      <line x1={x} x2={x} y1={CHART_MARGIN.top - 4} y2={bottom} className="profile-playhead__line" />
      <path d={`M${x - 4} ${CHART_MARGIN.top - 8} L${x + 4} ${CHART_MARGIN.top - 8} L${x} ${CHART_MARGIN.top - 3} Z`} className="profile-playhead__head" />
    </g>
  );
};
