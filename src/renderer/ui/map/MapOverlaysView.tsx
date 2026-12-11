import type { Map as MaplibreMap } from 'maplibre-gl';
import { LoadState } from '@renderer/model/LoadState';
import { LayerId } from '@renderer/model/LayerId';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { IS_BETA_PROMOTED } from '@shared/billing/BetaPromotion';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { describeStartBetaHint } from '@renderer/ui/billing/SubscriptionDisplay';
import { FieldReportToolbarView } from '@renderer/ui/report/FieldReportToolbarView';
import { FlythroughBarView } from './FlythroughBarView';
import { FlythroughHudView } from './FlythroughHudView';
import { FlythroughPhotoCardView } from './FlythroughPhotoCardView';
import { MapControlsView } from './MapControlsView';
import { MapPlaceSearchView } from './MapPlaceSearchView';
import { RouteToolbarView } from './RouteToolbarView';
import { ScaleBarView } from './ScaleBarView';
import { TrailLegendView } from './TrailLegendView';
import { WeatherOverlayView } from './WeatherOverlayView';

interface Props {
  map: MaplibreMap | null;
}

export const MapOverlaysView = ({ map }: Props) => {
  const isMapReady = useMapStatusStore((state) => state.isMapReady);
  const mountain = useExploreStore((state) => state.mountain);
  const networkState = useExploreStore((state) => state.networkState);
  const isFlying = useFlythroughStore((state) => state.isActive);
  const isPhotoLayerOn = useLayerStore((state) => state.visibility[LayerId.PHOTOS]);
  const isWeatherEffectOn = useLayerStore((state) => state.visibility[LayerId.WEATHER_EFFECT]);
  const isBetaOpen = useSubscriptionStore((state) => state.isBetaOpen);
  const isSignedOut = useAccountStore((state) => state.status === AccountStatus.SIGNED_OUT);
  const isStartHintVisible = isMapReady && !mountain;
  const betaHint = describeStartBetaHint(isSignedOut, isBetaOpen, IS_BETA_PROMOTED);

  return (
    <div className="map-overlays">
      {isFlying && isWeatherEffectOn ? <WeatherOverlayView /> : null}
      {networkState === LoadState.LOADING || !isMapReady ? <div className="progress map-overlays__progress" /> : null}
      {isFlying ? (
        <>
          <FlythroughHudView />
          <FlythroughBarView />
          {isPhotoLayerOn ? <FlythroughPhotoCardView /> : null}
        </>
      ) : (
        <>
          {/* 좌상단 한 줄: 지명 검색창을 맨 앞에, 이어서 경로 작성 툴바·현장 제보 버튼 (가상 등산 중에는 모두 숨긴다) */}
          <div className="map-toolbar">
            <MapPlaceSearchView />
            <RouteToolbarView />
            <FieldReportToolbarView />
          </div>
          <MapControlsView map={map} />
          <TrailLegendView />
        </>
      )}
      {isFlying ? null : <ScaleBarView />}
      {isStartHintVisible && betaHint !== null ? (
        <div className="map-hint map-hint--beta">
          <span className="caps">베타</span>
          <span>{betaHint}</span>
        </div>
      ) : null}
      {isStartHintVisible ? (
        <div className="map-hint">
          <span className="caps">시작하기</span>
          <span>좌측 목록에서 산을 선택하면 위성영상·3D 지형·등산로를 불러옵니다.</span>
        </div>
      ) : null}
    </div>
  );
};
