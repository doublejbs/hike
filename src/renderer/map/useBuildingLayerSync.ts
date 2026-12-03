import type { Map as MaplibreMap } from 'maplibre-gl';
import { LayerId } from '@renderer/model/LayerId';
import { useSceneStore } from '@renderer/state/SceneStore';
import { buildBuildingCollection } from './FeatureBuilders';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';
import type { SceneSourceBuilder, SceneSourceReporter } from './useSceneSourceBuild';
import { useSceneSourceBuild } from './useSceneSourceBuild';

const BUILDING_LAYERS = [MapLayerId.BUILDING_EXTRUSION];

/** IPC 요청은 취소할 수 없으므로 취소되면 결과만 버린다(useSceneSourceBuild가 signal을 확인) */
const buildBuildings: SceneSourceBuilder = async (path) => {
  const { buildings, isTruncated } = await window.hike.fetchBuildings(path);
  const collection = buildBuildingCollection(buildings);

  return { collection, count: collection.features.length, isPartial: isTruncated };
};

const reportBuildings: SceneSourceReporter = (state, result) => {
  useSceneStore.getState().setBuildings(state, result?.count ?? 0, result?.isPartial ?? false);
};

/** 가상 등산에 들어가면(토글 켜짐) 경로 양쪽 300 m의 OSM 건물을 한 번 불러와 입체로 둔다. 같은 경로면 다시 부르지 않는다 */
export const useBuildingLayerSync = (map: MaplibreMap | null): void => {
  useSceneSourceBuild(map, {
    sourceId: MapSourceId.BUILDINGS,
    layerId: LayerId.BUILDINGS,
    mapLayers: BUILDING_LAYERS,
    build: buildBuildings,
    report: reportBuildings,
  });
};
