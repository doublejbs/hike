import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { LayerId } from '@renderer/model/LayerId';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import type { MapLayerId } from './MapLayerId';

/**
 * 장면 입체 레이어는 가상 등산 중 + 토글 켜짐일 때만 보인다 (계획 화면 가독성 유지).
 * isSuppressed면 조건과 관계없이 숨긴다 (예: 나무 스프라이트가 그리는 동안의 도형 나무).
 */
export const useSceneLayerVisibility = (
  map: MaplibreMap | null,
  layerId: LayerId,
  mapLayers: MapLayerId[],
  isSuppressed = false,
): boolean => {
  const isActive = useFlythroughStore((state) => state.isActive);
  const isOn = useLayerStore((state) => state.visibility[layerId]);
  const isVisible = isActive && isOn && !isSuppressed;

  useEffect(() => {
    if (!map) {
      return;
    }

    mapLayers.forEach((mapLayer) => {
      if (map.getLayer(mapLayer)) {
        map.setLayoutProperty(mapLayer, 'visibility', isVisible ? 'visible' : 'none');
      }
    });
  }, [map, isVisible, mapLayers]);

  return isOn;
};
