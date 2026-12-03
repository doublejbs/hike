import { create } from 'zustand';
import { FlythroughMode } from '@renderer/model/FlythroughMode';

export const FLYTHROUGH_SPEEDS = [1, 2, 4, 8, 16];

/** 스텝 버튼·←/→ 한 번에 이동하는 거리 (m) */
export const FLYTHROUGH_STEP_METERS = 150;

interface FlythroughState {
  isActive: boolean;
  isPlaying: boolean;
  /** 경로 시작점부터의 진행 거리 (m) */
  distance: number;
  speed: number;
  mode: FlythroughMode;
  enter: (distance?: number) => void;
  exit: () => void;
  setPlaying: (isPlaying: boolean) => void;
  togglePlaying: () => void;
  setDistance: (distance: number) => void;
  setSpeed: (speed: number) => void;
  setMode: (mode: FlythroughMode) => void;
}

export const useFlythroughStore = create<FlythroughState>()((set, get) => ({
  isActive: false,
  isPlaying: false,
  distance: 0,
  speed: 2,
  mode: FlythroughMode.FIRST_PERSON,
  enter: (distance = 0) => set({ isActive: true, isPlaying: false, distance }),
  exit: () => set({ isActive: false, isPlaying: false }),
  setPlaying: (isPlaying) => set({ isPlaying }),
  togglePlaying: () => set({ isPlaying: !get().isPlaying }),
  setDistance: (distance) => set({ distance: Math.max(0, distance) }),
  setSpeed: (speed) => set({ speed }),
  setMode: (mode) => set({ mode }),
}));
