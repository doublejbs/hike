import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { LayerId } from '@renderer/model/LayerId';
import { useLayerStore } from '@renderer/state/LayerStore';
import { resolveBaseMapVisibility } from '@renderer/util/BaseMapVisibility';
import { PLACE_LABEL_LAYER_IDS, STANDARD_MAP_LAYER_IDS } from './BaseMapLayers';
import { FIELD_REPORT_LAYER_IDS } from './FieldReportLayers';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';
import { SKY_OFF, SKY_ON } from './MapStyle';
import { useIsSceneStyleEngaged } from './useSceneLightingSync';

/** 토글 하나가 그대로 표시 여부가 되는 레이어 묶음 (배경 지도·지명은 resolveBaseMapVisibility가 정한다) */
export const LAYER_GROUPS: ReadonlyArray<readonly [LayerId, readonly MapLayerId[]]> = [
  [LayerId.HILLSHADE, [MapLayerId.HILLSHADE]],
  [LayerId.TRAILS, [MapLayerId.TRAIL_CASING, MapLayerId.TRAIL_LINE, MapLayerId.TRAIL_HIT]],
  [
    LayerId.EAST_WEST_TRAIL,
    [
      MapLayerId.EAST_WEST_TRAIL_CASING,
      MapLayerId.EAST_WEST_TRAIL_LINE,
      MapLayerId.EAST_WEST_TRAIL_HIT,
      MapLayerId.EAST_WEST_TRAIL_LABEL,
    ],
  ],
  [LayerId.POIS, [MapLayerId.POI_SYMBOL]],
  [LayerId.PHOTOS, [MapLayerId.PHOTO_CLUSTER, MapLayerId.PHOTO_CLUSTER_COUNT, MapLayerId.PHOTO_SYMBOL]],
  [LayerId.FIELD_REPORTS, FIELD_REPORT_LAYER_IDS],
];

const setLayersVisible = (map: MaplibreMap, mapLayers: readonly MapLayerId[], isVisible: boolean): void => {
  mapLayers.forEach((mapLayer) => {
    if (map.getLayer(mapLayer)) {
      map.setLayoutProperty(mapLayer, 'visibility', isVisible ? 'visible' : 'none');
    }
  });
};

/** 레이어 토글·배경 지도·지형 과장·하늘 설정을 지도에 반영한다 */
export const useLayerControlSync = (map: MaplibreMap | null): void => {
  const visibility = useLayerStore((state) => state.visibility);
  const exaggeration = useLayerStore((state) => state.exaggeration);
  const baseMap = useLayerStore((state) => state.baseMap);
  const isTerrainOn = visibility[LayerId.TERRAIN];
  const isSkyOn = visibility[LayerId.SKY];
  /** 가상 등산 장면 조명·날씨가 하늘을 맡는 동안에는 여기서 덮어쓰지 않는다 (끝나면 다시 기본 하늘로) */
  const isSceneOwningSky = useIsSceneStyleEngaged() && isSkyOn;

  useEffect(() => {
    if (!map) {
      return;
    }

    LAYER_GROUPS.forEach(([layerId, mapLayers]) => {
      setLayersVisible(map, mapLayers, visibility[layerId]);
    });

    const { isSatelliteVisible, isStandardVisible, isPlaceLabelsVisible } = resolveBaseMapVisibility({
      baseMap,
      isBaseMapOn: visibility[LayerId.SATELLITE],
      isPlaceLabelsOn: visibility[LayerId.PLACE_LABELS],
    });

    setLayersVisible(map, [MapLayerId.SATELLITE], isSatelliteVisible);
    setLayersVisible(map, STANDARD_MAP_LAYER_IDS, isStandardVisible);
    setLayersVisible(map, PLACE_LABEL_LAYER_IDS, isPlaceLabelsVisible);
  }, [map, visibility, baseMap]);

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
