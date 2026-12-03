import { create } from 'zustand';
import type { Photo } from '@shared/model/Photo';
import { LoadState } from '@renderer/model/LoadState';

interface PhotoState {
  /** 선택한 산 영역의 현장 사진 (영역 중심에서 가까운 순) */
  photos: Photo[];
  photosState: LoadState;
  setPhotos: (photos: Photo[], state: LoadState) => void;
}

export const usePhotoStore = create<PhotoState>()((set) => ({
  photos: [],
  photosState: LoadState.IDLE,
  setPhotos: (photos, photosState) => set({ photos, photosState }),
}));
