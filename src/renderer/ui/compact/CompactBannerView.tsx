import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { WIDE_SCREEN_HINT } from './CompactDisplay';

/** 위쪽 줄 아래 PC 안내 배너 (F33). 가상 등산 중에는 숨긴다 */
export const CompactBannerView = () => {
  const isFlying = useFlythroughStore((state) => state.isActive);

  if (isFlying) {
    return null;
  }

  return (
    <p className="compact-banner" role="note">
      <span className="caps">PC</span>
      <span>{WIDE_SCREEN_HINT}</span>
    </p>
  );
};
