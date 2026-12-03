import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { LayerId } from '@renderer/model/LayerId';
import { useLayerStore } from '@renderer/state/LayerStore';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';
import { SKY_OFF, SKY_ON } from './MapStyle';
import { useIsSceneStyleEngaged } from './useSceneLightingSync';

const LAYER_GROUPS: Array<[LayerId, MapLayerId[]]> = [
  [LayerId.SATELLITE, [MapLayerId.SATELLITE]],
  [LayerId.HILLSHADE, [MapLayerId.HILLSHADE]],
  [LayerId.TRAILS, [MapLayerId.TRAIL_CASING, MapLayerId.TRAIL_LINE, MapLayerId.TRAIL_HIT]],
  [LayerId.POIS, [MapLayerId.POI_SYMBOL]],
  [LayerId.PHOTOS, [MapLayerId.PHOTO_CLUSTER, MapLayerId.PHOTO_CLUSTER_COUNT, MapLayerId.PHOTO_SYMBOL]],
];

/** 레이어 토글·지형 과장·하늘 설정을 지도에 반영한다 */
export const useLayerControlSync = (map: MaplibreMap | null): void => {
  const visibility = useLayerStore((state) => state.visibility);
  const exaggeration = useLayerStore((state) => state.exaggeration);
  const isTerrainOn = visibility[LayerId.TERRAIN];
  const isSkyOn = visibility[LayerId.SKY];
  /** 가상 등산 장면 조명·날씨가 하늘을 맡는 동안에는 여기서 덮어쓰지 않는다 (끝나면 다시 기본 하늘로) */
  const isSceneOwningSky = useIsSceneStyleEngaged() && isSkyOn;

  useEffect(() => {
    if (!map) {
      return;
    }

    LAYER_GROUPS.forEach(([layerId, mapLayers]) => {
      const isVisible = visibility[layerId];

      mapLayers.forEach((mapLayer) => {
        if (map.getLayer(mapLayer)) {
          map.setLayoutProperty(mapLayer, 'visibility', isVisible ? 'visible' : 'none');
        }
      });
    });
  }, [map, visibility]);

  useEffect(() => {
    if (!map) {
      return;
    }

    map.setTerrain(isTerrainOn ? { source: MapSourceId.DEM_TERRAIN, exaggeration } : null);
  }, [map, isTerrainOn, exaggeration]);

  useEffect(() => {
    if (!map || isSceneOwningSky) {
      return;
    }

    map.setSky(isSkyOn ? SKY_ON : SKY_OFF);
  }, [map, isSkyOn, isSceneOwningSky]);
};
