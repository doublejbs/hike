import { AddLayerErrorAction } from '@renderer/model/AddLayerErrorAction';

/*
 * 나무 스프라이트 컨트롤러(TreeSpriteController)의 판단 중 지도·three 없이 정할 수 있는 것.
 */

/**
 * addLayer(또는 직전 getLayer/removeLayer)가 던졌을 때: 스타일이 아직 로드 중이면 style.load를 기다리고,
 * 이미 로드된 상태의 예외면 기다려도 다시 오지 않으므로 실패로 보고한다(그래야 도형 나무가 보인다).
 */
export const resolveAddLayerErrorAction = (isStyleLoaded: boolean): AddLayerErrorAction =>
  isStyleLoaded ? AddLayerErrorAction.FAIL : AddLayerErrorAction.WAIT_FOR_STYLE;

/**
 * 정리 시 지도에서 뗄 레이어 (붙어 있는 레이어 + 렌더 중 실패해 제거를 미룬 레이어).
 * 지도가 이미 제거(중)이면 MapLibre가 스타일을 파괴하며 onRemove로 자원을 해제하므로 아무것도 떼지 않는다.
 */
export const collectLayersToRemove = <T>(layers: ReadonlyArray<T | null>, isMapAlive: boolean): T[] => {
  if (!isMapAlive) {
    return [];
  }

  return [...new Set(layers.filter((layer): layer is T => layer !== null))];
};

interface TreeSpriteStartInput {
  /** 스프라이트 묶음이 만들어졌는지 */
  hasBatch: boolean;
  /** 가상 등산 중인지 */
  isActive: boolean;
}

/** three 모듈·아틀라스 PNG는 처음 스프라이트 묶음이 생기거나 가상 등산에 처음 들어갈 때 불러온다 */
export const shouldStartTreeSprite = ({ hasBatch, isActive }: TreeSpriteStartInput): boolean =>
  hasBatch || isActive;
