import type { Map as MaplibreMap } from 'maplibre-gl';
import { AddLayerErrorAction } from '@renderer/model/AddLayerErrorAction';
import type { TreeSpriteImages } from '@renderer/service/TreeSpriteAtlas';
import { TREE_SPRITE_CATALOG, loadTreeSpriteImages } from '@renderer/service/TreeSpriteAtlas';
import { useTreeSpriteStore } from '@renderer/state/TreeSpriteStore';
import type { TreeSpriteBatch } from '@renderer/util/TreeSpriteBatch';
import type { TreeSpriteLighting } from '@renderer/util/TreeSpriteLighting';
import { collectLayersToRemove, resolveAddLayerErrorAction } from '@renderer/util/TreeSpritePolicy';
import { MapLayerId } from './MapLayerId';
import { isMapRegistered } from './MapRegistry';
// 타입만 가져온다: three가 든 레이어 모듈은 start()에서 동적 import로 따로 받는다 (렌더러 메인 청크에서 분리)
import type { TreeSpriteLayer, TreeSpriteLayerOptions } from './TreeSpriteLayer';

/** 스프라이트 레이어를 이 레이어 바로 아래에 둔다 (도형 나무 레이어와 같은 자리: 선택 지점·라벨보다 아래) */
const BEFORE_LAYER_ID = MapLayerId.SELECTION_POINT;

type TreeSpriteLayerFactory = (options: TreeSpriteLayerOptions) => TreeSpriteLayer;

const toFailureReason = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

/**
 * 지도 하나의 나무 스프라이트 레이어 수명을 맡는다 (React와 분리).
 * - three 레이어 모듈(동적 import)과 아틀라스 이미지를 불러온 뒤 커스텀 레이어를 붙인다. 실패하면 onFailure → 도형 나무로 대체.
 * - 시간대 조명은 스토어를 직접 구독해 셰이더로 넘긴다 (조명이 바뀔 때마다 React 렌더를 일으키지 않는다).
 * - WebGL 컨텍스트 손실 시 MapLibre가 스타일을 파괴하며 레이어 onRemove(자원 해제)를 부르고,
 *   복구 시 스냅샷으로 다시 만든 스타일에는 커스텀 레이어가 없으므로 새 레이어를 다시 붙인다.
 * - destroy 뒤에는 아무것도 하지 않는다 (StrictMode 이중 마운트·맵 제거 안전).
 */
export class TreeSpriteController {
  private layer: TreeSpriteLayer | null = null;

  /** 렌더 도중 실패해 다음 작업에서 떼기로 한 레이어. 그 전에 destroy되면 destroy가 뗀다 */
  private pendingRemovalLayer: TreeSpriteLayer | null = null;

  /** 동적 import한 레이어 모듈의 생성 함수 (불러오기 전에는 null) */
  private createLayer: TreeSpriteLayerFactory | null = null;

  private images: TreeSpriteImages | null = null;

  private batch: TreeSpriteBatch | null = null;

  private isVisible = false;

  private isDestroyed = false;

  private isFailed = false;

  private isWaitingForStyle = false;

  private readonly unsubscribeLighting: () => void;

  constructor(
    private readonly map: MaplibreMap,
    private readonly onFailure: (reason: string) => void,
  ) {
    map.on('webglcontextlost', this.handleContextLost);
    map.on('webglcontextrestored', this.handleContextRestored);
    this.unsubscribeLighting = useTreeSpriteStore.subscribe((state, previous) => {
      if (state.lighting !== previous.lighting) {
        this.layer?.setLighting(state.lighting);
      }
    });
    void this.start();
  }

  setBatch(batch: TreeSpriteBatch | null): void {
    this.batch = batch;
    this.layer?.setBatch(batch);
  }

  setVisible(isVisible: boolean): void {
    this.isVisible = isVisible;
    this.layer?.setVisible(isVisible);
  }

  destroy(): void {
    this.isDestroyed = true;
    this.unsubscribeLighting();
    this.map.off('webglcontextlost', this.handleContextLost);
    this.map.off('webglcontextrestored', this.handleContextRestored);
    this.map.off('style.load', this.handleStyleLoad);

    const layers = collectLayersToRemove([this.layer, this.pendingRemovalLayer], isMapRegistered(this.map));

    this.layer = null;
    this.pendingRemovalLayer = null;
    layers.forEach((layer) => {
      this.removeLayerSafely(layer);
    });
  }

  private get lighting(): TreeSpriteLighting {
    return useTreeSpriteStore.getState().lighting;
  }

  /** 컨텍스트 손실 중에는 스타일이 없어 getLayer가 던지므로 그때는 건너뛴다 (onRemove가 이미 자원을 해제했다) */
  private removeLayerSafely(layer: TreeSpriteLayer): void {
    try {
      if (this.map.getLayer(layer.id)) {
        this.map.removeLayer(layer.id);
      }
    } catch {
      // 스타일이 파괴된 상태: 뗄 레이어가 없다
    }
  }

  private isStyleLoaded(): boolean {
    try {
      return Boolean(this.map.isStyleLoaded());
    } catch {
      return false;
    }
  }

  private start = async (): Promise<void> => {
    try {
      const [images, layerModule] = await Promise.all([loadTreeSpriteImages(), import('./TreeSpriteLayer')]);

      this.images = images;
      this.createLayer = (options) => new layerModule.TreeSpriteLayer(options);
    } catch (error) {
      this.reportFailure(toFailureReason(error, '나무 스프라이트 모듈·아틀라스를 불러오지 못했습니다.'));

      return;
    }

    this.attachLayer();
  };

  private reportFailure(reason: string): void {
    if (this.isDestroyed || this.isFailed) {
      return;
    }

    this.isFailed = true;
    this.onFailure(reason);
  }

  private attachLayer = (): void => {
    const catalog = TREE_SPRITE_CATALOG;
    const createLayer = this.createLayer;

    if (
      this.isDestroyed ||
      this.isFailed ||
      this.layer ||
      !this.images ||
      !createLayer ||
      !catalog ||
      !isMapRegistered(this.map)
    ) {
      return;
    }

    const layer = createLayer({
      catalog,
      images: this.images,
      onFailure: this.handleLayerFailure,
      onRemoved: this.handleLayerRemoved,
    });

    try {
      // 컨텍스트 손실을 거친 이전 레이어가 남아 있으면 먼저 뗀다
      if (this.map.getLayer(layer.id)) {
        this.map.removeLayer(layer.id);
      }

      this.map.addLayer(layer, this.map.getLayer(BEFORE_LAYER_ID) ? BEFORE_LAYER_ID : undefined);
    } catch (error) {
      if (resolveAddLayerErrorAction(this.isStyleLoaded()) === AddLayerErrorAction.WAIT_FOR_STYLE) {
        // 스타일을 다시 불러오는 중(컨텍스트 복구 직후 등)이면 로드가 끝난 뒤 붙인다
        this.waitForStyle();

        return;
      }

      this.reportFailure(toFailureReason(error, '나무 스프라이트 레이어를 지도에 붙이지 못했습니다.'));

      return;
    }

    this.layer = layer;
    layer.setBatch(this.batch);
    layer.setVisible(this.isVisible);
    layer.setLighting(this.lighting);
  };

  private waitForStyle(): void {
    if (this.isWaitingForStyle) {
      return;
    }

    this.isWaitingForStyle = true;
    this.map.once('style.load', this.handleStyleLoad);
  }

  private handleStyleLoad = (): void => {
    this.isWaitingForStyle = false;
    this.attachLayer();
  };

  private handleLayerFailure = (reason: string): void => {
    this.reportFailure(reason);

    const layer = this.layer;

    this.layer = null;

    if (!layer) {
      return;
    }

    // render 도중에 불리므로 지금 레이어를 떼지 않고 다음 작업에서 뗀다 (그 전에 destroy되면 destroy가 뗀다)
    this.pendingRemovalLayer = layer;
    window.setTimeout(this.handlePendingRemoval, 0);
  };

  private handlePendingRemoval = (): void => {
    const [layer] = collectLayersToRemove([this.pendingRemovalLayer], isMapRegistered(this.map));

    this.pendingRemovalLayer = null;

    if (layer) {
      this.removeLayerSafely(layer);
    }
  };

  private handleLayerRemoved = (layer: TreeSpriteLayer): void => {
    if (this.layer === layer) {
      this.layer = null;
    }
  };

  private handleContextLost = (): void => {
    // 자원 해제는 스타일 파괴 시 onRemove가 맡는다. 복구되면 새 레이어를 붙인다
    this.layer = null;
  };

  private handleContextRestored = (): void => {
    this.attachLayer();
  };
}
