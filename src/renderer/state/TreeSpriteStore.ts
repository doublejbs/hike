import { create } from 'zustand';
import { TreeRenderMode } from '@renderer/model/TreeRenderMode';
import { TreeSpriteWarningKind } from '@renderer/model/TreeSpriteWarningKind';
import type { TreeSpriteBatch } from '@renderer/util/TreeSpriteBatch';
import type { TreeSpriteLighting } from '@renderer/util/TreeSpriteLighting';
import { NEUTRAL_SPRITE_LIGHTING, areTreeSpriteLightingsEqual } from '@renderer/util/TreeSpriteLighting';

interface TreeSpriteState {
  /** 스프라이트가 실패하면 SHAPE로 바뀌고 이후 도형 나무로 그린다 */
  renderMode: TreeRenderMode;
  /** 마지막으로 만든 나무의 스프라이트 인스턴스. 없거나(생성 전·고도 전부 실패) 경로가 바뀌면 null */
  batch: TreeSpriteBatch | null;
  /** 시간대 조명. 컨트롤러가 subscribe로 직접 받아 셰이더에 넘긴다 (React 렌더를 거치지 않는다) */
  lighting: TreeSpriteLighting;
  setBatch: (batch: TreeSpriteBatch | null) => void;
  setLighting: (lighting: TreeSpriteLighting) => void;
  /** 스프라이트를 쓸 수 없음: 도형 나무로 대체하고 콘솔에 한 번만 경고한다 */
  reportSpriteFailure: (reason: string) => void;
}

const WARNING_PREFIXES: Record<TreeSpriteWarningKind, string> = {
  [TreeSpriteWarningKind.ELEVATION_PARTIAL]: '고도를 구하지 못한 나무는 실사 스프라이트에서 뺍니다',
  [TreeSpriteWarningKind.ELEVATION_UNAVAILABLE]: '이번 나무 생성은 고도를 구하지 못해 도형 나무로 그립니다',
  [TreeSpriteWarningKind.SPRITE_FAILURE]: '실사 스프라이트를 쓸 수 없어 도형 나무로 대체합니다',
};

/** 이미 경고한 사유 종류 (세션 동안 유지) */
const warnedKinds = new Set<TreeSpriteWarningKind>();

/** 나무 스프라이트 경고는 사유 종류마다 세션에 한 번만 남긴다 (일시 대체 뒤의 영구 실패 원인도 남도록) */
export const warnTreeSprite = (kind: TreeSpriteWarningKind, reason: string): void => {
  if (warnedKinds.has(kind)) {
    return;
  }

  warnedKinds.add(kind);
  console.warn(`[나무] ${WARNING_PREFIXES[kind]}: ${reason}`);
};

/** 실사 나무 스프라이트 렌더링 상태 (생성 결과·대체 여부·시간대 조명) */
export const useTreeSpriteStore = create<TreeSpriteState>()((set, get) => ({
  renderMode: TreeRenderMode.SPRITE,
  batch: null,
  lighting: NEUTRAL_SPRITE_LIGHTING,
  setBatch: (batch) => set({ batch }),
  setLighting: (lighting) => {
    if (!areTreeSpriteLightingsEqual(get().lighting, lighting)) {
      set({ lighting });
    }
  },
  reportSpriteFailure: (reason) => {
    warnTreeSprite(TreeSpriteWarningKind.SPRITE_FAILURE, reason);
    set({ renderMode: TreeRenderMode.SHAPE });
  },
}));
