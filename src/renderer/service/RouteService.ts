import type { GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { Trail } from '@shared/model/Trail';
import { computePathLength, resamplePath } from '@shared/domain/geo/GeoMath';
import { buildProfile } from '@shared/domain/route/ProfileBuilder';
import { computeRouteStats } from '@shared/domain/route/RouteStats';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { findNearestNode, findShortestPath } from '@shared/domain/route/TrailGraph';
import type { TimetableWaypointSlots } from '@shared/model/TimetableWaypointSlots';
import {
  appendWaypointSlots,
  createEmptyWaypointSlots,
  pickWaypointSlots,
  removeWaypointSlotsAt,
  resizeWaypointSlots,
  reverseWaypointSlots,
} from '@shared/domain/route/TimetableSettingsRules';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { selectCanEditRoute, selectCanStartRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import type { RouteAnalysis, RouteGeometry, RouteSnapshot } from '@renderer/state/RouteStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import {
  SAMPLE_STEP_METERS,
  computeCumulativeTimes,
  sliceProfile,
  smoothElevations,
} from '@renderer/util/ProfileMath';
import { elevationSampler } from './ElevationSampler';
import { concatLegs, findRouteMaxSacScale, interpolateSourceElevations } from './RouteGeometry';
import { ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE, readSelectedRouteTarget, selectRouteMountain } from './RouteMountainPicker';

/** 클릭 지점을 등산로 노드로 스냅하는 최대 거리 (m) */
export const SNAP_RADIUS_METERS = 150;
/** DEM 노이즈 완화 이동 평균 창 */
const SMOOTHING_WINDOW = 5;
/** 저장된 경유점을 그래프 노드에 다시 붙일 때 허용 거리 (m) */
const REATTACH_RADIUS_METERS = 25;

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

let analysisToken = 0;

// 로그아웃·계정 전환 뒤에 끝난 이전 계정의 경로 분석 결과·알림을 버린다
onUserDataReset(() => {
  analysisToken += 1;
});

const roundTenth = (value: number): number => Math.round(value * 10) / 10;

const computeWaypointDistances = (legs: GeoPoint[][]): number[] => {
  const distances = [0];

  legs.forEach((leg) => {
    distances.push((distances.at(-1) ?? 0) + computePathLength(leg));
  });

  return distances;
};

interface RouteElevations {
  elevations: number[];
  /** DEM 타일을 불러오지 못해 주변 값으로 채운 지점 수 */
  missingCount: number;
}

const sampleRouteElevations = async (points: GeoPoint[], geometry: RouteGeometry): Promise<RouteElevations> => {
  if (geometry.sourcePath && geometry.sourcePath.length >= 2) {
    const distances = buildProfile(points, []).map((sample) => sample.distance);

    return { elevations: interpolateSourceElevations(geometry.sourcePath, distances), missingCount: 0 };
  }

  const { elevations, missingCount } = await elevationSampler.sampleElevations(points);

  return { elevations: smoothElevations(elevations, SMOOTHING_WINDOW), missingCount };
};

/** 경로 형상 → 리샘플링 → 고도 → 프로파일·통계를 다시 계산한다 (늦게 끝난 이전 계산은 버린다) */
export const analyzeRoute = async (): Promise<void> => {
  analysisToken += 1;

  const token = analysisToken;
  const store = useRouteStore.getState();
  const geometry: RouteGeometry = { waypoints: store.waypoints, legs: store.legs, sourcePath: store.sourcePath };
  const firstWaypoint = geometry.waypoints[0];

  if (!firstWaypoint) {
    store.setAnalysis(EMPTY_ANALYSIS, LoadState.IDLE);

    return;
  }

  const fullPath = geometry.legs.length > 0 ? concatLegs(geometry.legs) : [firstWaypoint.point];
  const points = fullPath.length >= 2 ? resamplePath(fullPath, SAMPLE_STEP_METERS) : fullPath;

  store.setAnalysisState(LoadState.LOADING);

  let elevations: number[];
  let missingCount = 0;
  let hasFailed = false;

  try {
    ({ elevations, missingCount } = await sampleRouteElevations(points, geometry));
  } catch {
    elevations = points.map(() => 0);
    hasFailed = true;
  }

  if (token !== analysisToken) {
    return;
  }

  // 늦게 끝난 이전 분석의 알림은 띄우지 않는다
  if (hasFailed) {
    showToast('고도 데이터를 불러오지 못해 0 m로 표시합니다.', ToastLevel.WARNING);
  } else if (missingCount > 0) {
    showToast(
      `일부 구간(${missingCount}개 지점)의 고도 데이터를 불러오지 못해 주변 값으로 채웠습니다.`,
      ToastLevel.WARNING,
    );
  }

  const profile: ProfileSample[] = buildProfile(points, elevations);
  const waypointDistances = computeWaypointDistances(geometry.legs);
  const legStats = geometry.legs.map((_, index) =>
    computeRouteStats(sliceProfile(profile, waypointDistances[index] ?? 0, waypointDistances[index + 1] ?? 0)),
  );
  // 산 영역 네트워크가 준비됐을 때만 믿는다 — 받는 중·실패면 화면 영역(F24)의 무관한 등산로가 섞여 있을 수 있다
  const { network, networkState } = useExploreStore.getState();

  useRouteStore.getState().setAnalysis(
    {
      profile,
      times: computeCumulativeTimes(profile),
      waypointDistances,
      stats: computeRouteStats(profile),
      legStats,
      maxSacScale:
        network && networkState === LoadState.READY ? findRouteMaxSacScale(fullPath, network.trails) : undefined,
      path: profile.map((sample) => ({ ...sample.point, elevation: roundTenth(sample.elevation) })),
      hasElevationFailed: hasFailed,
    },
    LoadState.READY,
  );
};

/**
 * 지금 경유점 수를 기준으로 경유점 자리 배열(머묾 F27·숙박 F30)을 바꾼 새 배열 — 형상을 바꾸기 전에 부른다.
 * 두 배열은 늘 같은 변환을 함께 받아 같은 자리를 따라 움직인다
 */
const deriveWaypointSlots = (
  transform: (slots: TimetableWaypointSlots, length: number) => TimetableWaypointSlots,
): TimetableWaypointSlots => {
  const { timetable, waypoints } = useRouteStore.getState();

  return transform(pickWaypointSlots(timetable), waypoints.length);
};

/** 경유점 addedCount개를 끝에 붙일 때의 자리 배열 (추가된 자리는 머묾 0·숙박 아님) */
const appendedWaypointSlots = (addedCount: number): TimetableWaypointSlots =>
  deriveWaypointSlots((slots, length) => appendWaypointSlots(slots, length, addedCount));

/**
 * 편집된 경로 형상과 그에 맞춘 자리 배열(머묾·숙박)을 반영하고 다시 분석한다.
 * 경유점 선택은 인덱스로 가리키므로, 목록이 바뀌면 다른 경유점을 가리키지 않게 선택을 해제한다.
 */
const applyGeometry = (geometry: RouteGeometry, slots: TimetableWaypointSlots): void => {
  const { selected, select } = useSelectionStore.getState();
  const { timetable, setGeometry } = useRouteStore.getState();

  useFlythroughStore.getState().exit();
  setGeometry(geometry, { ...timetable, stayMinutes: slots.stayMinutes, overnights: slots.overnights });

  if (selected?.type === ObjectType.WAYPOINT) {
    select(null);
  }

  void analyzeRoute();
};

const commitGeometry = (
  waypoints: SnappedWaypoint[],
  legs: GeoPoint[][],
  slots: TimetableWaypointSlots,
): void => {
  applyGeometry({ waypoints, legs, sourcePath: null }, slots);
};

/**
 * 경로 형상을 통째로 바꾼다 (탈출로로 바꾸기 — F28). 다른 편집과 같이 형상·자리 배열을 한 번의 set으로 바꾸고
 * 원본 경로(sourcePath)는 버린다
 */
export const replaceRouteGeometry = (
  geometry: Pick<RouteGeometry, 'waypoints' | 'legs'>,
  slots: TimetableWaypointSlots,
): void => {
  commitGeometry(geometry.waypoints, geometry.legs, slots);
};

/** 지금 경로의 스냅숏 (자리 배열은 경유점 수에 맞춘 새 배열) — restoreRouteSnapshot으로 되살린다 */
export const captureRouteSnapshot = (): RouteSnapshot => {
  const { waypoints, legs, sourcePath } = useRouteStore.getState();

  return {
    geometry: { waypoints, legs, sourcePath },
    slots: deriveWaypointSlots(resizeWaypointSlots),
  };
};

/** 스냅숏의 형상(원본 경로 sourcePath 포함)과 자리 배열(머묾·숙박)로 되돌린다 */
export const restoreRouteSnapshot = (snapshot: RouteSnapshot): void => {
  applyGeometry(snapshot.geometry, snapshot.slots);
};

/** 모든 연속 경유점을 최단 경로로 다시 잇는다. 연결이 끊기면 null */
const connectWaypoints = (graph: TrailGraph, waypoints: SnappedWaypoint[]): GeoPoint[][] | null => {
  const legs: GeoPoint[][] = [];

  for (let i = 1; i < waypoints.length; i += 1) {
    const from = waypoints[i - 1]?.nodeId;
    const to = waypoints[i]?.nodeId;

    if (!from || !to) {
      return null;
    }

    const leg = findShortestPath(graph, from, to);

    if (!leg) {
      return null;
    }

    legs.push(leg);
  }

  return legs;
};

/** 경로 작성 진입 안내 (등산로 그래프가 없을 때) */
export const ROUTE_NEEDS_MOUNTAIN_MESSAGE = '등산로 데이터가 아직 없습니다. 산을 먼저 선택하세요.';
/** 마지막 경유점이 가져온 경로(노드 없음)라 이어 붙일 수 없을 때 */
export const IMPORTED_ROUTE_APPEND_MESSAGE = '가져온 경로는 이어서 편집할 수 없습니다. 초기화 후 새로 작성하세요.';
/** 이전 경유점에서 등산로로 이어지지 않을 때 */
export const ROUTE_DISCONNECTED_MESSAGE = '이전 경유점과 등산로로 연결되지 않는 지점입니다.';
/** 산을 자동으로 고른 뒤에도 그래프가 비어 있을 때 (산 영역 등산로를 받는 중 — F26) */
export const ROUTE_GRAPH_LOADING_MESSAGE = '등산로를 불러오는 중입니다. 잠시 후 다시 시도하세요.';
/** 등산로 시작·끝 노드가 그래프에 없을 때 (F26) */
export const TRAIL_NOT_ROUTABLE_MESSAGE = '이 등산로는 경로로 쓸 수 없습니다.';

const enableEditing = (): void => {
  useRouteStore.getState().setEditing(true);
  useFlythroughStore.getState().exit();
};

/**
 * 경로 작성 켜기 (끄기는 언제나).
 * 등산로 그래프가 있으면 켤 수 있고(F26), 산을 고르지 않았으면 target(없으면 지금 고른 등산로·POI, 그것도 없으면 화면 중심) 기준으로 산을 먼저 고른다.
 * 경로 작성 상태 자체는 산 + 그래프(`selectCanEditRoute`)일 때만 켠다. 켰으면 true
 */
const startEditing = (target = readSelectedRouteTarget()): boolean => {
  const explore = useExploreStore.getState();

  if (!selectCanStartRoute(explore)) {
    showToast(ROUTE_NEEDS_MOUNTAIN_MESSAGE, ToastLevel.WARNING);

    return false;
  }

  const isAutoPicking = !explore.mountain;

  if (isAutoPicking && !selectRouteMountain(target)) {
    showToast(ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE, ToastLevel.WARNING);

    return false;
  }

  if (!selectCanEditRoute(useExploreStore.getState())) {
    showToast(isAutoPicking ? ROUTE_GRAPH_LOADING_MESSAGE : ROUTE_NEEDS_MOUNTAIN_MESSAGE, ToastLevel.WARNING);

    return false;
  }

  enableEditing();

  return true;
};

export const setEditing = (isEditing: boolean): void => {
  if (isEditing) {
    if (!useRouteStore.getState().isEditing) {
      trackEvent(AnalyticsEvent.ROUTE_EDIT_START);
    }

    startEditing();

    return;
  }

  useRouteStore.getState().setEditing(false);
};

/** 지도 클릭 지점을 가장 가까운 등산로 노드로 스냅해 경유점을 추가한다 */
export const addWaypointAt = (point: GeoPoint): void => {
  const explore = useExploreStore.getState();
  const { graph } = explore;

  if (!graph || !selectCanEditRoute(explore)) {
    showToast(ROUTE_NEEDS_MOUNTAIN_MESSAGE, ToastLevel.WARNING);

    return;
  }

  const nearest = findNearestNode(graph, point, SNAP_RADIUS_METERS);

  if (!nearest) {
    showToast(`${SNAP_RADIUS_METERS} m 이내에 등산로가 없습니다. 등산로 가까이 클릭하세요.`, ToastLevel.WARNING);

    return;
  }

  // 가져온 경로(동서트레일 구간 등)라도 경유점이 그래프 위에 있으면 이어서 편집할 수 있게 먼저 붙여 본다
  reattachWaypointsToGraph();

  const { waypoints, legs } = useRouteStore.getState();
  const last = waypoints.at(-1);
  const next: SnappedWaypoint = { nodeId: nearest.nodeId, point: nearest.point };

  if (!last) {
    commitGeometry([next], [], appendedWaypointSlots(1));

    return;
  }

  if (!last.nodeId) {
    showToast(IMPORTED_ROUTE_APPEND_MESSAGE, ToastLevel.WARNING);

    return;
  }

  if (last.nodeId === nearest.nodeId) {
    return;
  }

  const leg = findShortestPath(graph, last.nodeId, nearest.nodeId);

  if (!leg) {
    showToast(ROUTE_DISCONNECTED_MESSAGE, ToastLevel.WARNING);

    return;
  }

  commitGeometry([...waypoints, next], [...legs, leg], appendedWaypointSlots(1));
};

const toTrailLeg = (points: GeoPoint[]): GeoPoint[] => points.map((point) => ({ lng: point.lng, lat: point.lat }));

/** 그래프 노드에 붙은 경유점 (nodeId가 반드시 있다) */
type NodeWaypoint = SnappedWaypoint & { nodeId: string };

const toWaypoint = (graph: TrailGraph, nodeId: string): NodeWaypoint | null => {
  const node = graph.nodes.get(nodeId);

  return node ? { nodeId, point: { lng: node.point.lng, lat: node.point.lat } } : null;
};

/** 등산로 시작·끝 경유점 (어느 한쪽 노드라도 그래프에 없으면 null) */
const findTrailEnds = (trailId: string): { trail: Trail; start: NodeWaypoint; end: NodeWaypoint } | null => {
  const { network, graph } = useExploreStore.getState();
  const trail = network?.trails.find((candidate) => candidate.id === trailId);
  const startId = trail?.nodeIds[0];
  const endId = trail?.nodeIds.at(-1);

  if (!trail || !graph || !startId || !endId || trail.points.length < 2) {
    return null;
  }

  const start = toWaypoint(graph, startId);
  const end = toWaypoint(graph, endId);

  return start && end ? { trail, start, end } : null;
};

/**
 * 작성 중인 경로 끝에 등산로를 이어 붙인다 (F26).
 * 마지막 경유점에서 두 끝까지 최단 경로가 더 짧은 쪽(같으면 시작)으로 들어가 반대쪽 끝까지 등산로를 따라간다
 */
const appendTrail = (trail: Trail, start: NodeWaypoint, end: NodeWaypoint): void => {
  const { graph } = useExploreStore.getState();
  const { waypoints, legs } = useRouteStore.getState();
  const last = waypoints.at(-1);

  if (!graph || !last) {
    return;
  }

  if (!last.nodeId) {
    showToast(IMPORTED_ROUTE_APPEND_MESSAGE, ToastLevel.WARNING);

    return;
  }

  const toStart = findShortestPath(graph, last.nodeId, start.nodeId);
  const toEnd = findShortestPath(graph, last.nodeId, end.nodeId);

  const startLength = toStart ? computePathLength(toStart) : Number.POSITIVE_INFINITY;
  const endLength = toEnd ? computePathLength(toEnd) : Number.POSITIVE_INFINITY;
  const isEnteringAtStart = startLength <= endLength;
  const approach = isEnteringAtStart ? toStart : toEnd;

  // 두 끝 모두 이어지지 않으면 들어가는 쪽 경로도 없다
  if (!approach) {
    showToast(ROUTE_DISCONNECTED_MESSAGE, ToastLevel.WARNING);

    return;
  }

  const entry = isEnteringAtStart ? start : end;
  const exit = isEnteringAtStart ? end : start;
  const trailLeg = toTrailLeg(isEnteringAtStart ? trail.points : [...trail.points].reverse());
  const nextWaypoints = [...waypoints];
  const nextLegs = [...legs];

  if (last.nodeId !== entry.nodeId) {
    nextWaypoints.push(entry);
    nextLegs.push(approach);
  }

  nextWaypoints.push(exit);
  nextLegs.push(trailLeg);
  commitGeometry(nextWaypoints, nextLegs, appendedWaypointSlots(nextWaypoints.length - waypoints.length));
};

/**
 * 이 등산로로 경로 만들기 (F26).
 * 경로 작성 상태가 아니면 이 등산로 기준으로 산을 고르고 켠다. 경유점이 없으면 등산로 시작·끝으로 새 경로를, 있으면 끝에 이어 붙인다.
 * 선택은 그 등산로로 둔다
 */
export const createRouteFromTrail = (trailId: string): void => {
  const initialEnds = findTrailEnds(trailId);

  if (!initialEnds) {
    showToast(TRAIL_NOT_ROUTABLE_MESSAGE, ToastLevel.WARNING);

    return;
  }

  if (!useRouteStore.getState().isEditing) {
    const { trail } = initialEnds;

    if (!startEditing({ id: trail.id, points: trail.points })) {
      return;
    }
  }

  // 산을 새로 고르면 그래프가 다시 만들어질 수 있어 다시 찾는다
  const ends = findTrailEnds(trailId);

  if (!ends) {
    showToast(TRAIL_NOT_ROUTABLE_MESSAGE, ToastLevel.WARNING);

    return;
  }

  const { trail, start, end } = ends;

  if (useRouteStore.getState().waypoints.length === 0) {
    commitGeometry([start, end], [toTrailLeg(trail.points)], appendedWaypointSlots(2));
  } else {
    appendTrail(trail, start, end);
  }

  useSelectionStore.getState().select({ type: ObjectType.TRAIL, id: trail.id });
};

export const removeWaypoint = (index: number): void => {
  const { waypoints, legs } = useRouteStore.getState();

  if (index < 0 || index >= waypoints.length) {
    return;
  }

  const slots = deriveWaypointSlots((current, length) => removeWaypointSlotsAt(current, length, index));

  if (index === waypoints.length - 1) {
    commitGeometry(waypoints.slice(0, -1), legs.slice(0, -1), slots);

    return;
  }

  if (index === 0) {
    commitGeometry(waypoints.slice(1), legs.slice(1), slots);

    return;
  }

  const { graph } = useExploreStore.getState();
  const nextWaypoints = waypoints.filter((_, i) => i !== index);
  const before = nextWaypoints[index - 1]?.nodeId;
  const after = nextWaypoints[index]?.nodeId;
  const bridge = graph && before && after ? findShortestPath(graph, before, after) : null;

  if (!bridge) {
    showToast('이 경유점을 빼면 앞뒤 구간이 연결되지 않습니다.', ToastLevel.WARNING);

    return;
  }

  commitGeometry(nextWaypoints, [...legs.slice(0, index - 1), bridge, ...legs.slice(index + 1)], slots);
};

export const undoWaypoint = (): void => {
  removeWaypoint(useRouteStore.getState().waypoints.length - 1);
};

/** 전체 초기화: 머묾·숙박 배열은 비우고 페이스·짐·휴식 설정은 그대로 둔다 (F27·F30) */
export const clearRoute = (): void => {
  commitGeometry([], [], createEmptyWaypointSlots());
};

export const reverseRoute = (): void => {
  const { waypoints, legs, sourcePath } = useRouteStore.getState();

  if (waypoints.length < 2) {
    return;
  }

  applyGeometry(
    {
      waypoints: [...waypoints].reverse(),
      legs: [...legs].reverse().map((leg) => [...leg].reverse()),
      sourcePath: sourcePath ? [...sourcePath].reverse() : null,
    },
    deriveWaypointSlots(reverseWaypointSlots),
  );
};

/** 저장된·가져온 경로의 경유점을 그래프 노드에 다시 붙여 이어서 편집할 수 있게 한다 */
export const reattachWaypointsToGraph = (): void => {
  const { graph } = useExploreStore.getState();
  const { waypoints } = useRouteStore.getState();

  if (!graph || waypoints.length === 0 || waypoints.every((waypoint) => waypoint.nodeId)) {
    return;
  }

  const attached = waypoints.map((waypoint) => {
    const nearest = findNearestNode(graph, waypoint.point, REATTACH_RADIUS_METERS);

    return nearest ? { nodeId: nearest.nodeId, point: waypoint.point } : waypoint;
  });

  if (attached.every((waypoint) => waypoint.nodeId) && connectWaypoints(graph, attached)) {
    const { legs, sourcePath } = useRouteStore.getState();

    useRouteStore.getState().setGeometry({ waypoints: attached, legs, sourcePath });
  }
};
