import { create } from 'zustand';
import type { EscapeRoute } from '@shared/model/EscapeRoute';
import { toEscapeCheckpointKey } from '@shared/domain/route/EscapeRoute';
import type { EscapeTiming } from '@shared/domain/route/EscapeRouteTiming';
import { LoadState } from '@renderer/model/LoadState';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import type { RouteSnapshot } from './RouteStore';

/** 탈출로 한 행의 시간·하강 계산 상태 (F28-C) */
export interface EscapeTimingEntry {
  /** LOADING: 고도 받는 중, READY: 계산됨, ERROR: 고도를 받지 못함, IDLE: 하산 지점 없음 */
  state: LoadState;
  timing: EscapeTiming | null;
}

/** "여기서 하산하는 경로로 바꾸기" 되돌리기 (F28-D) */
export interface EscapeUndo {
  /** 바꾸기 전 형상과 머묾 배열 */
  snapshot: RouteSnapshot;
  /** 바꾼 뒤의 경유점 배열 — 지금 경로가 이것과 같을 때만 되돌릴 수 있다 (참조 비교) */
  appliedWaypoints: SnappedWaypoint[];
}

interface EscapeRouteState {
  /** IDLE: 계산하지 않음(잠김·경로 없음·경로 분석 중), LOADING: 하산 지점 찾는 중, READY: routes가 현재 경로 기준 */
  status: LoadState;
  /** 결과를 만든(또는 만드는 중인) 경유점 배열 (참조 — 경로가 바뀌었는지 판단) */
  waypoints: SnappedWaypoint[] | null;
  routes: EscapeRoute[];
  /** 결과를 만들 때의 확인 지점 수 — 탈출 거리 0(이미 하산 지점 위)으로 빠진 지점도 센다 */
  checkpointCount: number;
  /** routes와 같은 순서 */
  timings: EscapeTimingEntry[];
  /** 고른 행의 확인 지점 키 (toEscapeCheckpointKey) */
  selectedKey: string | null;
  undo: EscapeUndo | null;
  setLoading: (waypoints: SnappedWaypoint[]) => void;
  setResult: (
    waypoints: SnappedWaypoint[],
    routes: EscapeRoute[],
    checkpointCount: number,
    timings: EscapeTimingEntry[],
    selectedKey: string | null,
  ) => void;
  setTimings: (timings: EscapeTimingEntry[]) => void;
  setSelectedKey: (selectedKey: string | null) => void;
  setUndo: (undo: EscapeUndo | null) => void;
  /** 결과·선택을 비운다 (되돌리기는 남긴다 — 탭을 옮겨 다녀와도 되돌릴 수 있게) */
  clearResult: () => void;
  /** 모두 비운다 */
  reset: () => void;
}

const EMPTY_RESULT = {
  status: LoadState.IDLE,
  waypoints: null,
  routes: [],
  checkpointCount: 0,
  timings: [],
  selectedKey: null,
};

export const useEscapeRouteStore = create<EscapeRouteState>()((set) => ({
  ...EMPTY_RESULT,
  undo: null,
  setLoading: (waypoints) => set({ ...EMPTY_RESULT, status: LoadState.LOADING, waypoints }),
  setResult: (waypoints, routes, checkpointCount, timings, selectedKey) =>
    set({ status: LoadState.READY, waypoints, routes, checkpointCount, timings, selectedKey }),
  setTimings: (timings) => set({ timings }),
  setSelectedKey: (selectedKey) => set({ selectedKey }),
  setUndo: (undo) => set({ undo }),
  clearResult: () => set(EMPTY_RESULT),
  reset: () => set({ ...EMPTY_RESULT, undo: null }),
}));

/** 고른 탈출로 (없으면 null). 결과 배열의 원소를 그대로 돌려줘 같은 선택이면 다시 그리지 않는다 */
export const selectSelectedEscapeRoute = (state: Pick<EscapeRouteState, 'routes' | 'selectedKey'>): EscapeRoute | null =>
  state.selectedKey === null
    ? null
    : (state.routes.find((route) => toEscapeCheckpointKey(route.checkpoint) === state.selectedKey) ?? null);

/**
 * 지금 경로 기준의 고른 탈출로 (없으면 null). 결과를 만든 경유점 배열이 지금 경로와 다르면(경로를 고친 직후 — 디바운스로 아직 다시 계산하기 전) null.
 * 새 객체를 만들지 않아 같은 선택이면 다시 그리지 않는다
 */
export const selectCurrentEscapeRoute = (
  state: Pick<EscapeRouteState, 'waypoints' | 'routes' | 'selectedKey'>,
  waypoints: SnappedWaypoint[],
): EscapeRoute | null => (state.waypoints === waypoints ? selectSelectedEscapeRoute(state) : null);
