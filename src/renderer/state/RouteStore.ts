import { create } from 'zustand';
import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import type { SacScale } from '@shared/model/SacScale';
import { LoadState } from '@renderer/model/LoadState';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { createDefaultDeparture } from '@renderer/util/DateInput';

export interface RouteGeometry {
  waypoints: SnappedWaypoint[];
  /** legs[i]는 waypoints[i] → waypoints[i + 1] 구간 좌표 */
  legs: GeoPoint[][];
  /** 고도가 이미 있는 원본 경로(가져온 GPX·저장된 계획). 편집하면 null */
  sourcePath: ElevatedPoint[] | null;
}

export interface RouteAnalysis {
  profile: ProfileSample[];
  /** 프로파일 표본별 누적 예상 시간 (초) */
  times: number[];
  /** 경유점별 누적 거리 (m) */
  waypointDistances: number[];
  stats: RouteStats | null;
  legStats: RouteStats[];
  maxSacScale: SacScale | undefined;
  /** 저장용 경로(고도 포함) */
  path: ElevatedPoint[];
}

interface RouteState extends RouteGeometry, RouteAnalysis {
  isEditing: boolean;
  analysisState: LoadState;
  planId: string | null;
  createdAt: string | null;
  name: string;
  memo: string;
  departure: string;
  setEditing: (isEditing: boolean) => void;
  setGeometry: (geometry: RouteGeometry) => void;
  setAnalysis: (analysis: RouteAnalysis, state: LoadState) => void;
  setAnalysisState: (state: LoadState) => void;
  setPlanMeta: (meta: Partial<Pick<RouteState, 'planId' | 'createdAt' | 'name' | 'memo' | 'departure'>>) => void;
  resetRoute: () => void;
}

const EMPTY_ANALYSIS: RouteAnalysis = {
  profile: [],
  times: [],
  waypointDistances: [],
  stats: null,
  legStats: [],
  maxSacScale: undefined,
  path: [],
};

export const useRouteStore = create<RouteState>()((set) => ({
  waypoints: [],
  legs: [],
  sourcePath: null,
  ...EMPTY_ANALYSIS,
  isEditing: false,
  analysisState: LoadState.IDLE,
  planId: null,
  createdAt: null,
  name: '',
  memo: '',
  departure: createDefaultDeparture(),
  setEditing: (isEditing) => set({ isEditing }),
  setGeometry: (geometry) => set(geometry),
  setAnalysis: (analysis, analysisState) => set({ ...analysis, analysisState }),
  setAnalysisState: (analysisState) => set({ analysisState }),
  setPlanMeta: (meta) => set(meta),
  resetRoute: () =>
    set({
      waypoints: [],
      legs: [],
      sourcePath: null,
      ...EMPTY_ANALYSIS,
      analysisState: LoadState.IDLE,
      planId: null,
      createdAt: null,
      name: '',
      memo: '',
    }),
}));
