import { create } from 'zustand';
import type { OfflinePackProgress } from '@mobile/offline/OfflinePackDownloader';
import type { OfflinePackEntry } from '@mobile/util/OfflinePackIndex';

/** 오프라인 팩 화면 상태 (docs/MobileSpec.md 17) — 파일·색인은 OfflinePackService가 맡는다 */
interface OfflinePackState {
  /** 기기에 있는 모든 팩 (계정 거르기 전) */
  entries: OfflinePackEntry[];
  /** 팩 목록을 한 번이라도 읽었는지 */
  isLoaded: boolean;
  /** 지금 보일 팩의 계정 (로그인 계정, 없으면 마지막으로 알려진 계정). 모르면 null */
  ownerUserId: string | null;
  /** 받는 중인 계획 id → 진행률 */
  downloads: Record<string, OfflinePackProgress>;
  setEntries: (entries: OfflinePackEntry[]) => void;
  setOwner: (ownerUserId: string | null) => void;
  setDownload: (planId: string, progress: OfflinePackProgress | null) => void;
  reset: () => void;
}

const INITIAL_STATE = {
  entries: [],
  isLoaded: false,
  ownerUserId: null,
  downloads: {},
};

export const useOfflinePackStore = create<OfflinePackState>()((set) => ({
  ...INITIAL_STATE,
  setEntries: (entries) => set({ entries, isLoaded: true }),
  setOwner: (ownerUserId) => set({ ownerUserId }),
  setDownload: (planId, progress) =>
    set((state) => {
      const downloads = { ...state.downloads };

      if (progress === null) {
        delete downloads[planId];
      } else {
        downloads[planId] = progress;
      }

      return { downloads };
    }),
  reset: () => set(INITIAL_STATE),
}));
