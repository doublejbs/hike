import { useEffect, useRef, useState } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { TreeRenderMode } from '@renderer/model/TreeRenderMode';
import { useTreeSpriteStore } from '@renderer/state/TreeSpriteStore';
import type { TreeSpriteBatch } from '@renderer/util/TreeSpriteBatch';
import { shouldStartTreeSprite } from '@renderer/util/TreeSpritePolicy';
import { TreeSpriteController } from './TreeSpriteController';

interface TreeSpriteDisplayOptions {
  /** 그릴 나무 묶음 (없으면 null) */
  batch: TreeSpriteBatch | null;
  isVisible: boolean;
  /** 가상 등산 중인지 (처음 들어갈 때 three·아틀라스를 불러오기 시작한다) */
  isActive: boolean;
}

const handleSpriteFailure = (reason: string): void => {
  useTreeSpriteStore.getState().reportSpriteFailure(reason);
};

/**
 * 실사 나무 스프라이트 커스텀 레이어를 지도에 붙이고 묶음·표시를 전달한다.
 * - 컨트롤러(→ three 청크·아틀라스 PNG)는 처음 스프라이트 묶음이 생기거나 가상 등산에 처음 들어갈 때 만든다. 한 번 시작하면 유지한다.
 * - 시간대 조명은 컨트롤러가 스토어를 직접 구독한다 (조명 변화로 지도 화면 전체가 다시 렌더되지 않게).
 * - 스프라이트가 실패하면(렌더 모드 SHAPE) 컨트롤러를 정리해 레이어를 뗀다.
 * 컨트롤러는 effect 안에서 만들고 cleanup에서 정리하므로 StrictMode 이중 마운트에도 레이어가 하나만 남는다.
 */
export const useTreeSpriteLayer = (
  map: MaplibreMap | null,
  { batch, isVisible, isActive }: TreeSpriteDisplayOptions,
): void => {
  const renderMode = useTreeSpriteStore((state) => state.renderMode);
  const isEnabled = renderMode === TreeRenderMode.SPRITE;
  const [isStarted, setIsStarted] = useState(false);
  const controllerRef = useRef<TreeSpriteController | null>(null);

  // 렌더 중 상태 갱신(이전 값 비교)으로 한 번만 켠다 — 이후 가상 등산을 나가도 다시 불러오지 않는다
  if (!isStarted && shouldStartTreeSprite({ hasBatch: batch !== null, isActive })) {
    setIsStarted(true);
  }

  useEffect(() => {
    if (!map || !isEnabled || !isStarted) {
      return undefined;
    }

    const controller = new TreeSpriteController(map, handleSpriteFailure);

    controllerRef.current = controller;

    return () => {
      controller.destroy();

      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [map, isEnabled, isStarted]);

  // 아래 effect들은 컨트롤러가 새로 만들어질 때(map·isEnabled·isStarted 변경)도 다시 실행되어 현재 값을 넘긴다
  useEffect(() => {
    controllerRef.current?.setBatch(batch);
  }, [map, isEnabled, isStarted, batch]);

  useEffect(() => {
    controllerRef.current?.setVisible(isVisible);
  }, [map, isEnabled, isStarted, isVisible]);
};
