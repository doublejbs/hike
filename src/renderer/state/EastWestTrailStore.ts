import { create } from 'zustand';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import { LoadState } from '@renderer/model/LoadState';

interface EastWestTrailState {
  /** 동서트레일 구간 (번호 순). 불러오기 전·실패면 빈 목록 */
  sections: EastWestTrailSection[];
  loadState: LoadState;
  setSections: (sections: EastWestTrailSection[], loadState: LoadState) => void;
  setLoadState: (loadState: LoadState) => void;
}

/** 지연 로드한 동서트레일 데이터 (F19) */
export const useEastWestTrailStore = create<EastWestTrailState>()((set) => ({
  sections: [],
  loadState: LoadState.IDLE,
  setSections: (sections, loadState) => set({ sections, loadState }),
  setLoadState: (loadState) => set({ loadState }),
}));
