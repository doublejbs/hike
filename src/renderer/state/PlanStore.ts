import { create } from 'zustand';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { LoadState } from '@renderer/model/LoadState';

interface PlanState {
  plans: RoutePlan[];
  listState: LoadState;
  setPlans: (plans: RoutePlan[], state: LoadState) => void;
  setListState: (state: LoadState) => void;
}

export const usePlanStore = create<PlanState>()((set) => ({
  plans: [],
  listState: LoadState.IDLE,
  setPlans: (plans, listState) => set({ plans, listState }),
  setListState: (listState) => set({ listState }),
}));
