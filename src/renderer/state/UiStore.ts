import { create } from 'zustand';
import { InspectorTab } from '@renderer/model/InspectorTab';
import { PanelSection } from '@renderer/model/PanelSection';

interface UiState {
  inspectorTab: InspectorTab;
  isDockCollapsed: boolean;
  /** 프로파일 차트 호버 위치 (m). 없으면 null */
  hoverDistance: number | null;
  openSections: Record<PanelSection, boolean>;
  setInspectorTab: (tab: InspectorTab) => void;
  toggleDock: () => void;
  setHoverDistance: (distance: number | null) => void;
  setSectionOpen: (section: PanelSection, isOpen: boolean) => void;
}

export const useUiStore = create<UiState>()((set, get) => ({
  inspectorTab: InspectorTab.ROUTE,
  isDockCollapsed: false,
  hoverDistance: null,
  openSections: {
    [PanelSection.EXPLORE]: true,
    // 처음 열 때 데이터를 지연 로드한다 (F19)
    [PanelSection.EAST_WEST_TRAIL]: false,
    [PanelSection.FAVORITES]: true,
    [PanelSection.RECENT]: true,
    [PanelSection.LAYERS]: true,
    [PanelSection.PLANS]: true,
  },
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  toggleDock: () => set({ isDockCollapsed: !get().isDockCollapsed }),
  setHoverDistance: (hoverDistance) => set({ hoverDistance }),
  setSectionOpen: (section, isOpen) => set({ openSections: { ...get().openSections, [section]: isOpen } }),
}));
