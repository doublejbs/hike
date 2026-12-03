import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { formatDistance } from '@renderer/util/Format';

const TARGET_WIDTH_PX = 96;
const NICE_STEPS = [1, 2, 5];

const pickNiceDistance = (meters: number): number => {
  const exponent = Math.floor(Math.log10(meters));
  const candidates = NICE_STEPS.map((step) => step * 10 ** exponent);

  return [...candidates].reverse().find((candidate) => candidate <= meters) ?? candidates[0] ?? meters;
};

/** 지도 중심 기준 축척 막대 */
export const ScaleBarView = () => {
  const metersPerPixel = useMapStatusStore((state) => state.metersPerPixel);

  if (metersPerPixel <= 0) {
    return null;
  }

  const distance = pickNiceDistance(metersPerPixel * TARGET_WIDTH_PX);
  const width = distance / metersPerPixel;

  return (
    <div className="scale-bar" aria-label={`축척 ${formatDistance(distance)}`}>
      <div className="scale-bar__ruler" style={{ width }}>
        <span className="scale-bar__half" />
      </div>
      <span className="scale-bar__label num">{formatDistance(distance)}</span>
    </div>
  );
};
