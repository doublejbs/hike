import { create } from 'zustand';
import type { Mountain } from '@shared/model/Mountain';

interface FavoriteState {
  /** 즐겨찾기한 산 (최근에 추가한 순) */
  favorites: Mountain[];
  /** 서버 응답을 기다리는 산 id (별 버튼 aria-busy) */
  pendingIds: string[];
  setFavorites: (favorites: Mountain[]) => void;
  setPendingIds: (pendingIds: string[]) => void;
  resetFavorites: () => void;
}

export const useFavoriteStore = create<FavoriteState>()((set) => ({
  favorites: [],
  pendingIds: [],
  setFavorites: (favorites) => set({ favorites }),
  setPendingIds: (pendingIds) => set({ pendingIds }),
  resetFavorites: () => set({ favorites: [], pendingIds: [] }),
}));
