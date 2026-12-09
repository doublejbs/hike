import type { EscapeCheckpoint, EscapeRoute, ExitCandidate } from '@shared/model/EscapeRoute';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { resamplePath } from '@shared/domain/geo/GeoMath';
import type { RouteElevationSummary } from '@shared/domain/route/EscapeRoute';
import {
  MAX_TRAIL_END_SAMPLES,
  buildEscapeGeometry,
  collectEscapeCheckpoints,
  collectExitCandidates,
  findEscapeRoutes,
  isRouteOnGraph,
  listTrailEndNodeIds,
  selectTrailEndSampleIds,
  toEscapeCheckpointKey,
} from '@shared/domain/route/EscapeRoute';
import type { EscapeTiming } from '@shared/domain/route/EscapeRouteTiming';
import { computeEscapeTiming } from '@shared/domain/route/EscapeRouteTiming';
import { buildProfile } from '@shared/domain/route/ProfileBuilder';
import { pickWaypointSlots } from '@shared/domain/route/TimetableSettingsRules';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { fitToPath } from '@renderer/map/CameraMoves';
import { LoadState } from '@renderer/model/LoadState';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { ToastLevel } from '@renderer/model/ToastLevel';
import type { EscapeTimingEntry, EscapeUndo } from '@renderer/state/EscapeRouteStore';
import { selectSelectedEscapeRoute, useEscapeRouteStore } from '@renderer/state/EscapeRouteStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { showToast } from '@renderer/state/ToastStore';
import { ESCAPE_APPLY_FAILED_MESSAGE } from '@renderer/util/EscapeRouteDisplay';
import { SAMPLE_STEP_METERS, smoothElevations } from '@renderer/util/ProfileMath';
import { elevationSampler } from './ElevationSampler';
import { escapeRouteCache } from './EscapeRouteCache';
import { captureRouteSnapshot, replaceRouteGeometry, restoreRouteSnapshot } from './RouteService';

/** 다시 계산하기 전에 기다리는 시간 (ms) — 화면 이동(F24)으로 그래프가 잇달아 바뀔 때 한 번만 계산한다 */
export const ESCAPE_ANALYSIS_DEBOUNCE_MS = 200;

/** DEM 노이즈 완화 이동 평균 창 (경로 분석과 같다) */
const SMOOTHING_WINDOW = 5;

const ZERO_TIMING: EscapeTiming = { descent: 0, toblerSeconds: 0 };

/** 지금 분석하는 경로와 그 고도 요청 취소 신호 — 경로가 바뀔 때만 끊는다(그래프만 바뀌면 진행 중 요청을 둔다) */
let activeRoute: { waypoints: SnappedWaypoint[]; controller: AbortController } | null = null;
/** 분석 요청 번호 — 늦게 끝난 이전 요청이 결과를 쓰지 않게 한다 */
let requestToken = 0;
/** 표에 올린 결과의 번호 — 행별 고도 요청은 자기 결과가 아직 표에 있을 때만 쓴다 */
let resultToken = 0;
/** 표에 올린 결과의 입력 시그니처 (확인 지점 + 후보). 같은 경로에서 같으면 다시 계산하지 않는다 */
let resultSignature: string | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const isEscapeRouteAvailable = (): boolean =>
  selectCanUseFeature(PaidFeature.ESCAPE_ROUTE)(useSubscriptionStore.getState());

const cancelScheduledAnalysis = (): void => {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
};

/**
 * 경로가 바뀌었으면 이전 경로의 고도 요청을 끊고 새 취소 신호를 만든다.
 * 결과 번호도 올려 늦게 끝난(또는 취소로 실패한) 이전 경로의 행별 고도 응답이 새 경로 표에 쓰이지 않게 한다
 */
const acquireRouteSignal = (waypoints: SnappedWaypoint[]): AbortSignal => {
  if (activeRoute?.waypoints !== waypoints) {
    activeRoute?.controller.abort();
    activeRoute = { waypoints, controller: new AbortController() };
    resultSignature = null;
    resultToken += 1;
  }

  return activeRoute.controller.signal;
};

/** 진행 중인 계산을 버리고 결과·선택을 비운다 (경로 탭 언마운트·잠금 — 되돌리기는 남긴다) */
export const resetEscapeRoutes = (): void => {
  cancelScheduledAnalysis();
  requestToken += 1;
  resultToken += 1;
  resultSignature = null;
  activeRoute?.controller.abort();
  activeRoute = null;
  useEscapeRouteStore.getState().clearResult();
};

// 로그아웃·계정 전환: 이전 계정의 경로로 되돌리지 않게 되돌리기까지 비운다
onUserDataReset(() => {
  resetEscapeRoutes();
  useEscapeRouteStore.getState().reset();
});

/** 등산로 끝 노드 고도 (모르는 노드는 빠진다 — 후보에서 제외). 받은 값은 캐시해 다시 요청하지 않는다 */
const loadNodeElevations = async (
  graph: TrailGraph,
  nodeIds: string[],
  signal: AbortSignal,
): Promise<Map<string, number>> => {
  const cache = escapeRouteCache.nodeElevations;
  const missing = nodeIds.filter((nodeId) => !cache.has(nodeId));

  if (missing.length > 0) {
    try {
      const { values } = await elevationSampler.sampleElevationValues(
        missing.map((nodeId) => graph.nodes.get(nodeId)!.point),
        signal,
      );

      // 노드 좌표의 고도라 늦게 끝난 요청의 값도 그대로 맞다
      values.forEach((value, index) => {
        if (value !== null && Number.isFinite(value)) {
          cache.set(missing[index]!, value);
        }
      });
    } catch {
      // 고도를 받지 못한 노드는 등산로 끝 후보에서 뺀다
    }
  }

  const elevations = new Map<string, number>();

  nodeIds.forEach((nodeId) => {
    const elevation = cache.get(nodeId);

    if (elevation !== undefined) {
      elevations.set(nodeId, elevation);
    }
  });

  return elevations;
};

/** 경로 고도 분석 결과에서 최저·출발·도착 고도. 분석이 실패했으면(0 m로 채움) 모두 NaN — 고도 기준 후보를 만들지 않는다 */
const summarizeRouteElevations = (
  profile: readonly ProfileSample[],
  stats: RouteStats,
  hasElevationFailed: boolean,
): RouteElevationSummary => {
  const first = profile[0];
  const last = profile.at(-1);

  if (hasElevationFailed || !first || !last) {
    return { min: Number.NaN, start: Number.NaN, end: Number.NaN };
  }

  return { min: stats.minElevation, start: first.elevation, end: last.elevation };
};

/** 결과를 다시 계산할지 판단하는 입력 시그니처: 확인 지점 노드 + 하산 지점 후보 */
const toInputSignature = (checkpoints: readonly EscapeCheckpoint[], candidates: readonly ExitCandidate[]): string =>
  [
    checkpoints.map(toEscapeCheckpointKey).join(','),
    candidates.map((candidate) => `${candidate.nodeId}:${candidate.kind}:${candidate.name}`).join(','),
  ].join('|');

const toTimingKey = (route: EscapeRoute): string =>
  `${route.checkpoint.nodeId}>${route.exit?.nodeId ?? ''}:${route.path.length}:${(route.distance ?? 0).toFixed(1)}`;

/** 처음 보일 시간 상태: 하산 지점 없음은 IDLE, 거리 0·캐시에 있으면 바로 READY, 나머지는 고도를 받는 중 */
const createInitialTiming = (route: EscapeRoute): EscapeTimingEntry => {
  if (!route.exit || route.path.length === 0) {
    return { state: LoadState.IDLE, timing: null };
  }

  if (route.path.length < 2) {
    return { state: LoadState.READY, timing: ZERO_TIMING };
  }

  const cached = escapeRouteCache.timings.get(toTimingKey(route));

  return cached ? { state: LoadState.READY, timing: cached } : { state: LoadState.LOADING, timing: null };
};

interface FilledElevations {
  elevations: number[];
  hasMissing: boolean;
}

/** 한 행의 빠진 고도(null)를 그 행 안의 앞 값(맨 앞이면 처음 나오는 값)으로 채운다. 모두 빠졌으면 null */
const fillRowElevations = (values: ReadonlyArray<number | null>): FilledElevations | null => {
  const firstValid = values.find((value): value is number => value !== null && Number.isFinite(value));

  if (firstValid === undefined) {
    return null;
  }

  let previous = firstValid;
  let hasMissing = false;
  const elevations = values.map((value) => {
    if (value === null || !Number.isFinite(value)) {
      hasMissing = true;

      return previous;
    }

    previous = value;

    return value;
  });

  return { elevations, hasMissing };
};

const ERROR_TIMING: EscapeTimingEntry = { state: LoadState.ERROR, timing: null };

/**
 * 고도를 받아야 하는 행들의 시간·하강을 한 번의 고도 요청으로 계산한다.
 * 빠진 고도는 행마다 따로 채우고(이웃 행 값을 쓰지 않는다), 행 전체가 빠지면 그 행만 ERROR. 빠진 값이 있던 결과는 캐시하지 않는다.
 * 표의 결과가 그 사이 바뀌었으면 버린다
 */
const loadTimings = async (
  routes: EscapeRoute[],
  timings: EscapeTimingEntry[],
  signal: AbortSignal,
  token: number,
): Promise<void> => {
  const pending = timings.flatMap((entry, index) => (entry.state === LoadState.LOADING ? [index] : []));

  if (pending.length === 0) {
    return;
  }

  const pointsPerRoute: GeoPoint[][] = pending.map((index) => resamplePath(routes[index]!.path, SAMPLE_STEP_METERS));
  let values: Array<number | null>;

  try {
    ({ values } = await elevationSampler.sampleElevationValues(pointsPerRoute.flat(), signal));
  } catch {
    if (token === resultToken) {
      useEscapeRouteStore
        .getState()
        .setTimings(timings.map((entry) => (entry.state === LoadState.LOADING ? ERROR_TIMING : entry)));
    }

    return;
  }

  const next = [...timings];
  let offset = 0;

  pending.forEach((routeIndex, order) => {
    const points = pointsPerRoute[order]!;
    const filled = fillRowElevations(values.slice(offset, offset + points.length));

    offset += points.length;

    if (!filled) {
      next[routeIndex] = ERROR_TIMING;

      return;
    }

    const timing = computeEscapeTiming(buildProfile(points, smoothElevations(filled.elevations, SMOOTHING_WINDOW)));

    if (!filled.hasMissing) {
      escapeRouteCache.timings.set(toTimingKey(routes[routeIndex]!), timing);
    }

    next[routeIndex] = { state: LoadState.READY, timing };
  });

  if (token === resultToken) {
    useEscapeRouteStore.getState().setTimings(next);
  }
};

/**
 * 탈출로 분석 (F28-B·C): 등산로 끝 고도 → 하산 지점 후보 → 다중 출발 최단 거리 → 행마다 시간·하강.
 * 잠긴 계정·경로 분석 중·그래프 밖 경로면 계산하지 않고(DEM 요청도 없음) 결과를 비운다.
 * 같은 경로에서 입력 시그니처(확인 지점 + 후보)가 그대로면 다시 계산하지 않는다 — 화면 이동으로 그래프 객체만 새로 만들어진 경우.
 * 같은 경로에서 다시 계산하면 이전 결과를 보인 채 바꾸고, 고른 행은 같은 확인 지점이 남아 있으면 유지한다.
 * 경로가 바뀌면 진행 중이던 이전 경로의 고도 요청을 끊고 그 결과는 버린다
 */
export const analyzeEscapeRoutes = async (): Promise<void> => {
  cancelScheduledAnalysis();

  const escape = useEscapeRouteStore.getState();
  const { waypoints, legs, analysisState, stats, profile, hasElevationFailed } = useRouteStore.getState();
  const { graph, network } = useExploreStore.getState();

  // 바꾼 뒤 경로를 다시 고쳤으면 되돌리기는 버린다 (나중 편집을 덮어쓰지 않게)
  if (escape.undo && escape.undo.appliedWaypoints !== waypoints) {
    escape.setUndo(null);
  }

  if (
    !isEscapeRouteAvailable() ||
    !graph ||
    analysisState !== LoadState.READY ||
    !stats ||
    !isRouteOnGraph(graph, waypoints)
  ) {
    resetEscapeRoutes();

    return;
  }

  requestToken += 1;

  const token = requestToken;
  const signal = acquireRouteSignal(waypoints);
  const isSameRoute = escape.waypoints === waypoints && escape.status === LoadState.READY;

  if (!isSameRoute) {
    escape.setLoading(waypoints);
  }

  const checkpoints = collectEscapeCheckpoints({ graph, waypoints, legs });
  const trailEndNodeIds = listTrailEndNodeIds(graph);
  const sampleIds = selectTrailEndSampleIds(graph, trailEndNodeIds, checkpoints, MAX_TRAIL_END_SAMPLES);
  const nodeElevations = await loadNodeElevations(graph, sampleIds, signal);

  if (token !== requestToken) {
    return;
  }

  const candidates = collectExitCandidates({
    graph,
    pois: network?.pois ?? [],
    waypoints,
    trailEndNodeIds,
    nodeElevations,
    routeElevations: summarizeRouteElevations(profile, stats, hasElevationFailed),
  });
  const signature = toInputSignature(checkpoints, candidates);

  // 같은 경로·같은 입력: 표와 진행 중인 행별 고도 요청을 그대로 둔다
  if (isSameRoute && signature === resultSignature) {
    return;
  }

  resultSignature = signature;
  resultToken += 1;

  const currentResult = resultToken;
  const routes = findEscapeRoutes({ graph, waypoints, legs, candidates });
  const previousKey = isSameRoute ? useEscapeRouteStore.getState().selectedKey : null;
  const selectedKey =
    previousKey !== null && routes.some((route) => toEscapeCheckpointKey(route.checkpoint) === previousKey)
      ? previousKey
      : null;
  const timings = routes.map(createInitialTiming);

  useEscapeRouteStore.getState().setResult(waypoints, routes, checkpoints.length, timings, selectedKey);
  await loadTimings(routes, timings, signal, currentResult);
};

/** 짧게 기다렸다가 다시 계산한다 (경로·그래프·잠금·경로 분석 상태 변경 — 잇단 변경은 한 번으로 합친다) */
export const scheduleEscapeAnalysis = (): void => {
  cancelScheduledAnalysis();
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void analyzeEscapeRoutes();
  }, ESCAPE_ANALYSIS_DEBOUNCE_MS);
};

/** 행 고르기: 같은 행을 다시 고르면 해제한다. 고르면 지도를 그 탈출로에 맞춘다 */
export const selectEscapeRoute = (key: string): void => {
  const { selectedKey, setSelectedKey } = useEscapeRouteStore.getState();

  if (selectedKey === key) {
    setSelectedKey(null);

    return;
  }

  setSelectedKey(key);

  const route = selectSelectedEscapeRoute(useEscapeRouteStore.getState());

  if (route && route.path.length >= 2) {
    fitToPath(route.path);
  }
};

/** 지금 경로가 탈출로로 바꾼 그 결과일 때만 되돌릴 수 있다 */
export const isEscapeUndoAvailable = (undo: EscapeUndo | null, waypoints: SnappedWaypoint[]): boolean =>
  undo !== null && undo.appliedWaypoints === waypoints;

/**
 * "여기서 하산하는 경로로 바꾸기" (F28-D): 확인 지점까지 남기고 탈출 경로를 이어 붙인다.
 * RouteService.replaceRouteGeometry로 형상·머묾·숙박 배열을 한 번에 바꾸고, 바꾸기 전 스냅숏을 되돌리기로 남긴다. 바꿨으면 true
 */
export const applyEscapeRoute = (route: EscapeRoute): boolean => {
  if (!isEscapeRouteAvailable()) {
    return false;
  }

  const { waypoints, legs, timetable } = useRouteStore.getState();
  const next = buildEscapeGeometry({ waypoints, legs, slots: pickWaypointSlots(timetable), route });

  if (!next) {
    showToast(ESCAPE_APPLY_FAILED_MESSAGE, ToastLevel.WARNING);

    return false;
  }

  const escape = useEscapeRouteStore.getState();

  escape.setSelectedKey(null);
  escape.setUndo({ snapshot: captureRouteSnapshot(), appliedWaypoints: next.waypoints });
  replaceRouteGeometry(next, next.slots);

  return true;
};

/** 탈출로로 바꾸기 전 경로로 되돌린다. 그 뒤 경로를 고쳤으면 되돌리지 않는다. 되돌렸으면 true */
export const undoEscapeRoute = (): boolean => {
  const { undo, setUndo } = useEscapeRouteStore.getState();

  setUndo(null);

  if (!undo || !isEscapeUndoAvailable(undo, useRouteStore.getState().waypoints)) {
    return false;
  }

  restoreRouteSnapshot(undo.snapshot);

  return true;
};
