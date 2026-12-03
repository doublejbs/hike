import { create } from 'zustand';
import type { RecentEntry } from '@shared/cloud/RecentList';

interface RecentState {
  /** 최근 본 산 (최신순, 최대 RECENT_LIMIT개) */
  entries: RecentEntry[];
  setEntries: (entries: RecentEntry[]) => void;
  resetRecent: () => void;
}

export const useRecentStore = create<RecentState>()((set) => ({
  entries: [],
  setEntries: (entries) => set({ entries }),
  resetRecent: () => set({ entries: [] }),
}));
