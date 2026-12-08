import type { ReactNode } from 'react';
import { formatBearing, formatClock, formatDistance, formatDuration, formatElevation, formatSignedDegrees, formatSignedGrade } from '@renderer/util/Format';
import { useFlythroughReadout } from './useFlythroughReadout';
import { useSceneReadout } from './useSceneReadout';

interface CellProps {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
}

const HudCellView = ({ label, value, sub }: CellProps) => (
  <div className="hud__cell">
    <span className="hud__label">{label}</span>
    <span className="hud__value num">{value}</span>
    {sub ? <span className="hud__sub num">{sub}</span> : null}
  </div>
);

/** 가상 등산 계기판 HUD */
export const FlythroughHudView = () => {
  const { sample, total, heading, eta, elapsed, totalTime } = useFlythroughReadout();
  const scene = useSceneReadout();

  if (!sample) {
    return null;
  }

  const progress = total > 0 ? (sample.distance / total) * 100 : 0;

  return (
    <div className="hud" aria-live="off">
      <HudCellView label="ALT 고도" value={formatElevation(sample.elevation)} />
      <HudCellView
        label="GRADE 경사"
        value={formatSignedGrade(sample.grade)}
        sub={sample.grade > 0.5 ? '오르막' : sample.grade < -0.5 ? '내리막' : '평지'}
      />
      <HudCellView label="DIST 진행" value={formatDistance(sample.distance)} sub={`${progress.toFixed(0)}%`} />
      <HudCellView label="REM 잔여" value={formatDistance(total - sample.distance)} />
      <HudCellView label="HDG 방위" value={formatBearing(heading)} />
      <HudCellView label="T+ 경과" value={formatDuration(elapsed)} sub={`/ ${formatDuration(totalTime)}`} />
      <HudCellView label="ETA 예상 시각" value={eta ? formatClock(eta) : '—'} />
      {scene.sun ? (
        <HudCellView label="SUN 시간대" value={scene.sun.phaseLabel} sub={`고도 ${formatSignedDegrees(scene.sun.altitude)}`} />
      ) : null}
      {scene.weather ? (
        <HudCellView label="WX 날씨" value={scene.weather.label} sub={`세기 ${scene.weather.intensityPercent}%`} />
      ) : null}
      <div className="hud__progress" style={{ width: `${progress}%` }} />
    </div>
  );
};
