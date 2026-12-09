import { create } from 'zustand';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { LoadState } from '@renderer/model/LoadState';

interface PlanState {
  plans: RoutePlan[];
  /** 서버에 있지만 내용을 읽을 수 없는 계획의 id (F31 — 삭제·공유 끄기만 할 수 있다) */
  corruptedIds: string[];
  listState: LoadState;
  setPlans: (plans: RoutePlan[], state: LoadState, corruptedIds?: string[]) => void;
  setListState: (state: LoadState) => void;
}

export const usePlanStore = create<PlanState>()((set) => ({
  plans: [],
  corruptedIds: [],
  listState: LoadState.IDLE,
  setPlans: (plans, listState, corruptedIds = []) => set({ plans, listState, corruptedIds }),
  setListState: (listState) => set({ listState }),
}));
