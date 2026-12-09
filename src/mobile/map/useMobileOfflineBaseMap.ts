import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { PLACE_LABEL_LAYER_IDS, STANDARD_MAP_LAYER_IDS } from '@renderer/map/BaseMapLayers';
import { MapLayerId } from '@renderer/map/MapLayerId';
import { resolveMobileBaseMapVisibility } from '@mobile/util/MobileBaseMapVisibility';

const setLayersVisible = (map: MaplibreMap, layerIds: readonly MapLayerId[], isVisible: boolean): void => {
  layerIds.forEach((layerId) => {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(layerId, 'visibility', isVisible ? 'visible' : 'none');
    }
  });
};

/**
 * 오프라인이면 위성영상을 숨기고 일반 지도(오프라인 팩 벡터 타일)를 보이고, 다시 온라인이면 위성영상으로 돌린다
 * (docs/MobileSpec.md 17.6 — 데스크탑 배경 지도 전환 useLayerControlSync와 같은 레이어 묶음)
 */
export const useMobileOfflineBaseMap = (map: MaplibreMap | null, isOnline: boolean): void => {
  useEffect(() => {
    if (map === null) {
      return;
    }

    const { isSatelliteVisible, isStandardVisible, isPlaceLabelsVisible } =
      resolveMobileBaseMapVisibility(isOnline);

    setLayersVisible(map, [MapLayerId.SATELLITE], isSatelliteVisible);
    setLayersVisible(map, STANDARD_MAP_LAYER_IDS, isStandardVisible);
    setLayersVisible(map, PLACE_LABEL_LAYER_IDS, isPlaceLabelsVisible);
  }, [map, isOnline]);
};
