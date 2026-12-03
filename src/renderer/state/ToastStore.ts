import { create } from 'zustand';
import type { Toast } from '@renderer/model/Toast';
import { ToastLevel } from '@renderer/model/ToastLevel';

const TOAST_LIFETIME_MS = 4200;
const MAX_TOASTS = 4;

interface ToastState {
  toasts: Toast[];
  pushToast: (message: string, level?: ToastLevel) => void;
  dismissToast: (id: number) => void;
  clearToasts: () => void;
}

let nextToastId = 1;

export const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  pushToast: (message, level = ToastLevel.INFO) => {
    const id = nextToastId;

    nextToastId += 1;
    set({ toasts: [...get().toasts, { id, level, message }].slice(-MAX_TOASTS) });
    window.setTimeout(() => get().dismissToast(id), TOAST_LIFETIME_MS);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((toast) => toast.id !== id) }),
  clearToasts: () => set({ toasts: [] }),
}));

/** 컴포넌트 밖(서비스)에서 쓰는 단축 함수 */
export const showToast = (message: string, level: ToastLevel = ToastLevel.INFO): void => {
  useToastStore.getState().pushToast(message, level);
};

/** 떠 있는 토스트를 모두 지운다 (로그아웃·계정 전환 — 이전 계정의 안내가 남지 않게) */
export const clearToasts = (): void => {
  useToastStore.getState().clearToasts();
};
