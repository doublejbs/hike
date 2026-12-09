import { create } from 'zustand';
import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import type { SacScale } from '@shared/model/SacScale';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import type { TimetableWaypointSlots } from '@shared/model/TimetableWaypointSlots';
import { createDefaultTimetableSettings } from '@shared/domain/route/TimetableSettingsRules';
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
  /** 고도를 하나도 받지 못해 0 m로 채웠는지 — 고도 값(profile·stats)을 믿을 수 없다 */
  hasElevationFailed: boolean;
}

/** 형상과 경유점 자리 배열(머묾 F27·숙박 F30)을 함께 담은 경로 스냅숏 (탈출로로 바꾸기 되돌리기 — F28) */
export interface RouteSnapshot {
  geometry: RouteGeometry;
  slots: TimetableWaypointSlots;
}

interface RouteState extends RouteGeometry, RouteAnalysis {
  isEditing: boolean;
  analysisState: LoadState;
  planId: string | null;
  createdAt: string | null;
  name: string;
  memo: string;
  departure: string;
  /** 산행 시간표 설정 (F27 — 계획에 함께 저장, 잠긴 계정에서도 지우지 않는다) */
  timetable: TimetableSettings;
  setEditing: (isEditing: boolean) => void;
  /** 형상을 바꾼다. 시간표 설정(머묾·숙박 배열 등)을 함께 넘기면 한 번의 set으로 바꿔 길이가 어긋난 중간 상태를 내보내지 않는다 */
  setGeometry: (geometry: RouteGeometry, timetable?: TimetableSettings) => void;
  setAnalysis: (analysis: RouteAnalysis, state: LoadState) => void;
  setAnalysisState: (state: LoadState) => void;
  setPlanMeta: (meta: Partial<Pick<RouteState, 'planId' | 'createdAt' | 'name' | 'memo' | 'departure'>>) => void;
  setTimetable: (timetable: TimetableSettings) => void;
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
  hasElevationFailed: false,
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
  timetable: createDefaultTimetableSettings(0),
  setEditing: (isEditing) => set({ isEditing }),
  setGeometry: (geometry, timetable) => set(timetable ? { ...geometry, timetable } : geometry),
  setAnalysis: (analysis, analysisState) => set({ ...analysis, analysisState }),
  setAnalysisState: (analysisState) => set({ analysisState }),
  setPlanMeta: (meta) => set(meta),
  setTimetable: (timetable) => set({ timetable }),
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
      // 시간표 설정은 계획마다 따로 저장하므로 새 경로는 기본값에서 시작한다
      timetable: createDefaultTimetableSettings(0),
    }),
}));
