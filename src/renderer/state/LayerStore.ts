import { create } from 'zustand';
import type { UserSettings } from '@shared/cloud/SettingsCodec';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { LayerId } from '@renderer/model/LayerId';

export const MIN_EXAGGERATION = 1;
export const MAX_EXAGGERATION = 2;
const DEFAULT_EXAGGERATION = 1.3;
const DEFAULT_BASE_MAP = BaseMapId.SATELLITE;

/** 계정 설정으로 동기화하는 레이어 값 */
export type LayerSettings = UserSettings<LayerId, BaseMapId>;

interface LayerState {
  visibility: Record<LayerId, boolean>;
  exaggeration: number;
  /** 배경 지도 종류 (표시 여부는 visibility[LayerId.SATELLITE]) */
  baseMap: BaseMapId;
  toggleLayer: (id: LayerId) => void;
  setExaggeration: (value: number) => void;
  /** 배경 지도를 고른다 (같은 값이면 상태를 바꾸지 않는다) */
  setBaseMap: (id: BaseMapId) => void;
  /** 계정 설정을 한 번에 적용한다 (없는 레이어 값은 그대로, 과장은 범위로 clamp) */
  applySettings: (settings: LayerSettings) => void;
  /** 기본값으로 되돌린다 (로그아웃·계정 전환) */
  resetLayers: () => void;
}

const clampExaggeration = (value: number): number =>
  Math.min(MAX_EXAGGERATION, Math.max(MIN_EXAGGERATION, value));

const createDefaultVisibility = (): Record<LayerId, boolean> => ({
  [LayerId.SATELLITE]: true,
  [LayerId.PLACE_LABELS]: true,
  [LayerId.TERRAIN]: true,
  [LayerId.HILLSHADE]: true,
  [LayerId.TRAILS]: true,
  [LayerId.EAST_WEST_TRAIL]: true,
  [LayerId.POIS]: true,
  [LayerId.PHOTOS]: true,
  [LayerId.FIELD_REPORTS]: true,
  [LayerId.SKY]: true,
  [LayerId.TREES]: true,
  [LayerId.BUILDINGS]: true,
  [LayerId.SCENE_LIGHTING]: true,
  [LayerId.WEATHER_EFFECT]: true,
});

/** 레이어 기본값 (설정 해석 시 빠진 값의 기준) */
export const getDefaultLayerSettings = (): LayerSettings => ({
  visibility: createDefaultVisibility(),
  exaggeration: DEFAULT_EXAGGERATION,
  baseMap: DEFAULT_BASE_MAP,
});

export const useLayerStore = create<LayerState>()((set, get) => ({
  visibility: createDefaultVisibility(),
  exaggeration: DEFAULT_EXAGGERATION,
  baseMap: DEFAULT_BASE_MAP,
  toggleLayer: (id) => {
    const { visibility } = get();

    set({ visibility: { ...visibility, [id]: !visibility[id] } });
  },
  setExaggeration: (value) => set({ exaggeration: clampExaggeration(value) }),
  setBaseMap: (id) => {
    if (get().baseMap === id) {
      return;
    }

    set({ baseMap: id });
  },
  applySettings: (settings) => {
    const visibility = { ...get().visibility };

    for (const id of Object.values(LayerId)) {
      const visible = settings.visibility[id];

      if (typeof visible === 'boolean') {
        visibility[id] = visible;
      }
    }

    set({ visibility, exaggeration: clampExaggeration(settings.exaggeration), baseMap: settings.baseMap });
  },
  resetLayers: () =>
    set({
      visibility: createDefaultVisibility(),
      exaggeration: DEFAULT_EXAGGERATION,
      baseMap: DEFAULT_BASE_MAP,
    }),
}));
