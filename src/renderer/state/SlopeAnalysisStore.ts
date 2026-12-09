import { create } from 'zustand';
import type { SteepSection } from '@shared/model/SlopeAnalysis';

interface SlopeAnalysisState {
  /** 지도에 그릴 급경사 구간. 섹션이 없거나 READY가 아니면 null (지도에서 급경사·비교 경로를 지운다) */
  mapSections: SteepSection[] | null;
  /** 고른 급경사 구간 key (시작 표본 인덱스) */
  selectedKey: number | null;
  /** 비교할 저장 계획 id (화면 상태 — 저장하지 않는다) */
  comparePlanId: string | null;
  /** 지도에 그릴 구간을 바꾼다. 목록이 새로 계산되면(배열이 바뀌면) 고른 구간을 푼다 */
  showSections: (mapSections: SteepSection[] | null) => void;
  setSelectedKey: (selectedKey: number | null) => void;
  setComparePlanId: (comparePlanId: string | null) => void;
  reset: () => void;
}

const INITIAL_STATE = {
  mapSections: null,
  selectedKey: null,
  comparePlanId: null,
};

/** 경사·난이도 분석 화면 상태 (F29-E) */
export const useSlopeAnalysisStore = create<SlopeAnalysisState>()((set) => ({
  ...INITIAL_STATE,
  showSections: (mapSections) =>
    set((state) => (state.mapSections === mapSections ? state : { mapSections, selectedKey: null })),
  setSelectedKey: (selectedKey) => set({ selectedKey }),
  setComparePlanId: (comparePlanId) => set({ comparePlanId }),
  reset: () => set(INITIAL_STATE),
}));

/** 섹션이 READY라 지도에 경사 분석(급경사 구간·비교 경로)을 그려도 되는지 */
export const selectIsSlopeOverlayVisible = (state: Pick<SlopeAnalysisState, 'mapSections'>): boolean =>
  state.mapSections !== null;
