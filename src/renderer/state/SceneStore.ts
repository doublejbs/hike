import { create } from 'zustand';
import type { SunPosition } from '@shared/model/SceneLighting';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';
import type { WeatherEffect } from '@shared/model/WeatherEffect';
import { LoadState } from '@renderer/model/LoadState';

export const NO_WEATHER_EFFECT: WeatherEffect = { kind: WeatherEffectKind.NONE, intensity: 0 };

interface SceneClock {
  /** 현재 장면 시각의 태양 위치. 출발 시각을 알 수 없으면 null */
  sun: SunPosition | null;
  /** 현재 장면 시각이 속한 예보 칸. 예보 범위 밖이면 null */
  forecastHour: WeatherHour | null;
  weatherEffect: WeatherEffect;
}

interface SceneState extends SceneClock {
  treeState: LoadState;
  treeCount: number;
  /** 위성영상 타일 상한·실패로 경로 일부 구간에만 나무가 있다 */
  isTreePartial: boolean;
  buildingState: LoadState;
  buildingCount: number;
  /** 건물 수 상한(3000동)에 닿아 일부가 빠졌을 수 있다 */
  isBuildingPartial: boolean;
  setClock: (clock: Partial<SceneClock>) => void;
  resetClock: () => void;
  setTrees: (state: LoadState, count: number, isPartial: boolean) => void;
  setBuildings: (state: LoadState, count: number, isPartial: boolean) => void;
}

const EMPTY_CLOCK: SceneClock = { sun: null, forecastHour: null, weatherEffect: NO_WEATHER_EFFECT };

/** 가상 등산 장면(태양·날씨 효과)과 나무·건물 생성 상태 */
export const useSceneStore = create<SceneState>()((set) => ({
  ...EMPTY_CLOCK,
  treeState: LoadState.IDLE,
  treeCount: 0,
  isTreePartial: false,
  buildingState: LoadState.IDLE,
  buildingCount: 0,
  isBuildingPartial: false,
  setClock: (clock) => set(clock),
  resetClock: () => set(EMPTY_CLOCK),
  setTrees: (treeState, treeCount, isTreePartial) => set({ treeState, treeCount, isTreePartial }),
  setBuildings: (buildingState, buildingCount, isBuildingPartial) =>
    set({ buildingState, buildingCount, isBuildingPartial }),
}));
