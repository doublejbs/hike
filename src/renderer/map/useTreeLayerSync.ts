import type { Map as MaplibreMap } from 'maplibre-gl';
import { LayerId } from '@renderer/model/LayerId';
import { TreeRenderMode } from '@renderer/model/TreeRenderMode';
import { TreeSpriteWarningKind } from '@renderer/model/TreeSpriteWarningKind';
import { elevationSampler } from '@renderer/service/ElevationSampler';
import type { PlantedTree } from '@renderer/service/TreeBuilder';
import { TREE_SEED, buildTreeCollection } from '@renderer/service/TreeBuilder';
import { TREE_SPRITE_CATALOG } from '@renderer/service/TreeSpriteAtlas';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useSceneStore } from '@renderer/state/SceneStore';
import { useTreeSpriteStore, warnTreeSprite } from '@renderer/state/TreeSpriteStore';
import type { TreeSpriteBatch } from '@renderer/util/TreeSpriteBatch';
import { buildTreeSpriteInstances, packTreeSpriteBatch } from '@renderer/util/TreeSpriteBatch';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';
import type { SceneSourceBuildResult, SceneSourceBuilder, SceneSourceReporter } from './useSceneSourceBuild';
import { useSceneSourceBuild } from './useSceneSourceBuild';
import { useTreeSpriteLayer } from './useTreeSpriteLayer';

/** 대체 경로(도형 나무) 레이어 */
const TREE_LAYERS = [MapLayerId.TREE_TRUNK, MapLayerId.TREE_CROWN, MapLayerId.TREE_CROWN_TOP];

interface TreeSceneBuildResult extends SceneSourceBuildResult {
  /** 스프라이트 인스턴스. 스프라이트를 쓸 수 없거나 고도를 하나도 구하지 못하면 null (도형 나무로 그린다) */
  spriteBatch: TreeSpriteBatch | null;
}

interface SpriteBatchResult {
  batch: TreeSpriteBatch;
  /** 고도를 구하지 못해 스프라이트에서 뺀 나무 수 */
  excludedCount: number;
}

/**
 * 나무 밑동 고도는 ElevationSampler(Terrarium z14 bilinear)로 생성 시 한 번 구한다.
 * map.queryTerrainElevation은 지금 그려진(카메라 근처) DEM 타일만 정확하고 없으면 0을 돌려주며 과장 배율이 곱해져 있어
 * 회랑 전체(최대 1만 5천 그루)를 미리 배치하는 용도로 쓸 수 없다. 원 고도(m)를 저장하고 배율은 셰이더 uniform이 곱한다.
 * 고도 타일이 빠진 나무는 이웃 값으로 채우면 뜨거나 묻히므로 그 나무만 뺀다. 전부 빠지면 null → 도형 나무.
 * signal이 취소되면(경로 변경·가상 등산 종료) AbortError로 멈춘다.
 */
const buildSpriteBatch = async (
  trees: PlantedTree[],
  signal: AbortSignal,
): Promise<SpriteBatchResult | null> => {
  const catalog = TREE_SPRITE_CATALOG;

  if (!catalog || trees.length === 0 || useTreeSpriteStore.getState().renderMode !== TreeRenderMode.SPRITE) {
    return null;
  }

  try {
    const { values } = await elevationSampler.sampleElevationValues(
      trees.map((tree) => tree.point),
      signal,
    );
    const { instances, excludedCount } = buildTreeSpriteInstances(trees, values, TREE_SEED);

    signal.throwIfAborted();

    if (instances.length === 0) {
      warnTreeSprite(
        TreeSpriteWarningKind.ELEVATION_UNAVAILABLE,
        '나무 위치의 고도 타일을 하나도 불러오지 못했습니다.',
      );

      return null;
    }

    if (excludedCount > 0) {
      warnTreeSprite(
        TreeSpriteWarningKind.ELEVATION_PARTIAL,
        `나무 위치의 고도 타일 일부를 불러오지 못했습니다 (${excludedCount}그루 제외).`,
      );
    }

    return { batch: packTreeSpriteBatch(instances, catalog), excludedCount };
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }

    warnTreeSprite(
      TreeSpriteWarningKind.ELEVATION_UNAVAILABLE,
      error instanceof Error ? error.message : '나무 위치의 고도를 불러오지 못했습니다.',
    );

    return null;
  }
};

/**
 * 위성영상 타일 상한·실패로 빠진 타일이 있거나 고도가 없어 뺀 스프라이트 나무가 있으면 일부 구간에만 나무가 있다.
 * 스프라이트로 그리면 개수는 실제로 그리는 스프라이트 그루 수다.
 */
const buildTrees: SceneSourceBuilder<TreeSceneBuildResult> = async (path, signal) => {
  const result = await buildTreeCollection(path, signal);
  const sprite = await buildSpriteBatch(result.trees, signal);

  return {
    collection: result.collection,
    count: sprite ? sprite.batch.treeCount : result.treeCount,
    isPartial: result.missingTiles > 0 || (sprite?.excludedCount ?? 0) > 0,
    spriteBatch: sprite?.batch ?? null,
  };
};

const reportTrees: SceneSourceReporter<TreeSceneBuildResult> = (state, result) => {
  useTreeSpriteStore.getState().setBatch(result?.spriteBatch ?? null);
  useSceneStore.getState().setTrees(state, result?.count ?? 0, result?.isPartial ?? false);
};

/**
 * 가상 등산에 들어가면(토글 켜짐) 경로 회랑의 3D 나무를 한 번 만든다. 같은 경로면 다시 만들지 않는다.
 * 실사 스프라이트가 그리는 동안 도형 나무 레이어는 숨기고, 스프라이트를 쓸 수 없으면 도형 나무로 그린다
 * (도형 나무 소스 데이터는 항상 만들어 두어 대체가 즉시 이루어진다).
 */
export const useTreeLayerSync = (map: MaplibreMap | null): void => {
  const renderMode = useTreeSpriteStore((state) => state.renderMode);
  const batch = useTreeSpriteStore((state) => state.batch);
  const isActive = useFlythroughStore((state) => state.isActive);
  const isOn = useLayerStore((state) => state.visibility[LayerId.TREES]);
  const isSpriteDrawing = renderMode === TreeRenderMode.SPRITE && batch !== null;

  useSceneSourceBuild(map, {
    sourceId: MapSourceId.TREES,
    layerId: LayerId.TREES,
    mapLayers: TREE_LAYERS,
    build: buildTrees,
    report: reportTrees,
    isMapLayerSuppressed: isSpriteDrawing,
  });
  useTreeSpriteLayer(map, { batch, isVisible: isActive && isOn && isSpriteDrawing, isActive });
};
