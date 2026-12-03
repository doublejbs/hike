import { describe, expect, it } from 'vitest';
import { AddLayerErrorAction } from '@renderer/model/AddLayerErrorAction';
import {
  collectLayersToRemove,
  resolveAddLayerErrorAction,
  shouldStartTreeSprite,
} from '@renderer/util/TreeSpritePolicy';

describe('TreeSpritePolicy — 커스텀 레이어 추가 실패', () => {
  it('스타일이 아직 로드 중이면 로드를 기다렸다가 다시 붙인다', () => {
    expect(resolveAddLayerErrorAction(false)).toBe(AddLayerErrorAction.WAIT_FOR_STYLE);
  });

  it('스타일이 이미 로드됐는데 실패하면 실패로 보고해 도형 나무로 대체한다 (영원히 기다리지 않음)', () => {
    expect(resolveAddLayerErrorAction(true)).toBe(AddLayerErrorAction.FAIL);
  });
});

describe('TreeSpritePolicy — 정리할 레이어', () => {
  it('붙어 있는 레이어와 실패해 제거를 미룬 레이어를 모두 뗀다', () => {
    expect(collectLayersToRemove(['live', 'failed'], true)).toEqual(['live', 'failed']);
  });

  it('없는 항목은 건너뛰고 같은 레이어는 한 번만 뗀다', () => {
    expect(collectLayersToRemove([null, 'failed', 'failed'], true)).toEqual(['failed']);
    expect(collectLayersToRemove([null, null], true)).toEqual([]);
  });

  it('지도가 이미 제거됐으면 아무것도 떼지 않는다 (스타일 파괴 시 onRemove가 자원을 해제한다)', () => {
    expect(collectLayersToRemove(['live', 'failed'], false)).toEqual([]);
  });
});

describe('TreeSpritePolicy — 지연 시작', () => {
  it('스프라이트 묶음이 생기거나 가상 등산에 들어가야 시작한다', () => {
    expect(shouldStartTreeSprite({ hasBatch: false, isActive: false })).toBe(false);
    expect(shouldStartTreeSprite({ hasBatch: true, isActive: false })).toBe(true);
    expect(shouldStartTreeSprite({ hasBatch: false, isActive: true })).toBe(true);
  });
});
