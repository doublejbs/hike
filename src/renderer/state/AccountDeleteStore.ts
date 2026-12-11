import { create } from 'zustand';

/** 계정 삭제 확인 창 상태 (F35) */
interface AccountDeleteState {
  isOpen: boolean;
  isDeleting: boolean;
  /** 실패 안내 (한글). 없으면 null */
  errorMessage: string | null;
  open: () => void;
  close: () => void;
  beginDeleting: () => void;
  failDeleting: (message: string) => void;
  finishDeleting: () => void;
}

export const useAccountDeleteStore = create<AccountDeleteState>()((set) => ({
  isOpen: false,
  isDeleting: false,
  errorMessage: null,
  open: () => set({ isOpen: true, isDeleting: false, errorMessage: null }),
  close: () => set({ isOpen: false, isDeleting: false, errorMessage: null }),
  beginDeleting: () => set({ isDeleting: true, errorMessage: null }),
  failDeleting: (message) => set({ isDeleting: false, errorMessage: message }),
  finishDeleting: () => set({ isOpen: false, isDeleting: false, errorMessage: null }),
}));
