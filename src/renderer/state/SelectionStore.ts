import { create } from 'zustand';
import type { ObjectRef } from '@renderer/model/ObjectRef';

interface SelectionState {
  selected: ObjectRef | null;
  select: (ref: ObjectRef | null) => void;
}

export const useSelectionStore = create<SelectionState>()((set) => ({
  selected: null,
  select: (selected) => set({ selected }),
}));
