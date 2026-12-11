import { LoadState } from '@renderer/model/LoadState';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { FlythroughHudView } from '@renderer/ui/map/FlythroughHudView';
import { CompactFlythroughBarView } from './CompactFlythroughBarView';

/** 좁은 화면 지도 오버레이 (F33): 불러오는 중 표시, 가상 등산 HUD·컨트롤만 */
export const CompactMapOverlaysView = () => {
  const isMapReady = useMapStatusStore((state) => state.isMapReady);
  const networkState = useExploreStore((state) => state.networkState);
  const isFlying = useFlythroughStore((state) => state.isActive);

  return (
    <div className="map-overlays map-overlays--compact">
      {networkState === LoadState.LOADING || !isMapReady ? <div className="progress map-overlays__progress" /> : null}
      {isFlying ? (
        <>
          <FlythroughHudView />
          <CompactFlythroughBarView />
        </>
      ) : null}
    </div>
  );
};
