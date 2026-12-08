import type { GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { computePathLength, resamplePath } from '@shared/domain/geo/GeoMath';
import { computeRouteStats } from '@shared/domain/route/RouteStats';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { findNearestNode, findShortestPath } from '@shared/domain/route/TrailGraph';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import type { SnappedWaypoint } from '@renderer/model/SnappedWaypoint';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { selectCanEditRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import type { RouteAnalysis, RouteGeometry } from '@renderer/state/RouteStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import {
  SAMPLE_STEP_METERS,
  buildProfile,
  computeCumulativeTimes,
  sliceProfile,
  smoothElevations,
} from '@renderer/util/ProfileMath';
import { elevationSampler } from './ElevationSampler';
import { concatLegs, findRouteMaxSacScale, interpolateSourceElevations } from './RouteGeometry';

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
    },
    LoadState.READY,
  );
};

/**
 * 편집된 경로 형상을 반영하고 다시 분석한다.
 * 경유점 선택은 인덱스로 가리키므로, 목록이 바뀌면 다른 경유점을 가리키지 않게 선택을 해제한다.
 */
const applyGeometry = (geometry: RouteGeometry): void => {
  const { selected, select } = useSelectionStore.getState();

  useFlythroughStore.getState().exit();
  useRouteStore.getState().setGeometry(geometry);

  if (selected?.type === ObjectType.WAYPOINT) {
    select(null);
  }

  void analyzeRoute();
};

const commitGeometry = (waypoints: SnappedWaypoint[], legs: GeoPoint[][]): void => {
  applyGeometry({ waypoints, legs, sourcePath: null });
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

/** 경로 작성 진입 안내 (산을 고르지 않았거나 등산로 그래프가 없을 때) */
export const ROUTE_NEEDS_MOUNTAIN_MESSAGE = '등산로 데이터가 아직 없습니다. 산을 먼저 선택하세요.';

/** 경로 작성은 산을 골랐고 그래프가 있을 때만 켠다 (끄기는 언제나). 화면 영역 등산로(F24)만으로는 켜지 않는다 */
export const setEditing = (isEditing: boolean): void => {
  if (isEditing && !selectCanEditRoute(useExploreStore.getState())) {
    showToast(ROUTE_NEEDS_MOUNTAIN_MESSAGE, ToastLevel.WARNING);

    return;
  }

  useRouteStore.getState().setEditing(isEditing);

  if (isEditing) {
    useFlythroughStore.getState().exit();
  }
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

  const { waypoints, legs } = useRouteStore.getState();
  const last = waypoints.at(-1);
  const next: SnappedWaypoint = { nodeId: nearest.nodeId, point: nearest.point };

  if (!last) {
    commitGeometry([next], []);

    return;
  }

  if (!last.nodeId) {
    showToast('가져온 경로는 이어서 편집할 수 없습니다. 초기화 후 새로 작성하세요.', ToastLevel.WARNING);

    return;
  }

  if (last.nodeId === nearest.nodeId) {
    return;
  }

  const leg = findShortestPath(graph, last.nodeId, nearest.nodeId);

  if (!leg) {
    showToast('이전 경유점과 등산로로 연결되지 않는 지점입니다.', ToastLevel.WARNING);

    return;
  }

  commitGeometry([...waypoints, next], [...legs, leg]);
};

export const removeWaypoint = (index: number): void => {
  const { waypoints, legs } = useRouteStore.getState();

  if (index < 0 || index >= waypoints.length) {
    return;
  }

  if (index === waypoints.length - 1) {
    commitGeometry(waypoints.slice(0, -1), legs.slice(0, -1));

    return;
  }

  if (index === 0) {
    commitGeometry(waypoints.slice(1), legs.slice(1));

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

  commitGeometry(nextWaypoints, [...legs.slice(0, index - 1), bridge, ...legs.slice(index + 1)]);
};

export const undoWaypoint = (): void => {
  removeWaypoint(useRouteStore.getState().waypoints.length - 1);
};

export const clearRoute = (): void => {
  commitGeometry([], []);
};

export const reverseRoute = (): void => {
  const { waypoints, legs, sourcePath } = useRouteStore.getState();

  if (waypoints.length < 2) {
    return;
  }

  applyGeometry({
    waypoints: [...waypoints].reverse(),
    legs: [...legs].reverse().map((leg) => [...leg].reverse()),
    sourcePath: sourcePath ? [...sourcePath].reverse() : null,
  });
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
