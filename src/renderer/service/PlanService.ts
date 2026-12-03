import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import { PLAN_NAME_MAX_LENGTH } from '@shared/model/PlanLimits';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { computeDistance } from '@shared/domain/geo/GeoMath';
import { parseGpx } from '@shared/domain/gpx/GpxCodec';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { createUuid } from '@shared/util/Uuid';
import { reportCloudError } from '@renderer/cloud/CloudErrorReporter';
import { CloudRequestError, describeCloudFailure } from '@renderer/cloud/CloudRequestError';
import type { CloudSession } from '@renderer/cloud/CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from '@renderer/cloud/CloudSession';
import { MOUNTAINS } from '@renderer/data/Mountains';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { fitToPath } from '@renderer/map/CameraMoves';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import { selectMountain } from './MountainService';
import { splitPathAtWaypoints } from './RouteGeometry';
import { analyzeRoute, reattachWaypointsToGraph } from './RouteService';

/** 가져온 GPX를 큐레이션 산에 연결하는 최대 거리 (m) */
const NEAREST_MOUNTAIN_RADIUS_METERS = 12_000;

const truncateName = (name: string): string => name.slice(0, PLAN_NAME_MAX_LENGTH);

/** 분석 중에 저장하면 새 경유점과 이전 경로가 섞이므로 막는다 */
const isAnalysisPending = (): boolean => {
  if (useRouteStore.getState().analysisState !== LoadState.LOADING) {
    return false;
  }

  showToast('경로 분석이 끝난 뒤 저장해 주세요.', ToastLevel.WARNING);

  return true;
};

const SIGN_IN_REQUIRED_MESSAGE = '로그인한 뒤 이용해 주세요.';
const LIST_FAILED_MESSAGE = '저장된 계획 목록을 불러오지 못했습니다.';
const SAVE_FAILED_MESSAGE = '계획을 저장하지 못했습니다.';
const DELETE_FAILED_MESSAGE = '계획을 삭제하지 못했습니다.';

/**
 * 계정 저장소 실패 안내. 저장소가 호출마다 돌려준 분류(한도 초과·만료 등)를 쓰고,
 * 인증 만료면 로그아웃(로그인 화면)으로 보낸다(null). 서버 오류가 아니면(입력 검증 실패 등) 원래 문구.
 */
const describePlanFailure = (error: unknown, fallback: string): string | null => {
  if (!(error instanceof CloudRequestError)) {
    return toErrorMessage(error, fallback);
  }

  if (reportCloudError(error) === CloudErrorKind.AUTH_EXPIRED) {
    return null;
  }

  return describeCloudFailure(error, fallback);
};

/** 가장 최근 목록 요청 번호 (늦게 끝난 앞 요청의 결과는 버린다) */
let listRequest = 0;

/** 계정의 계획 목록 (로그인 상태에서는 서버가 유일한 저장소). 계정이 바뀐 뒤 도착한 결과는 버린다 */
export const refreshPlans = async (): Promise<void> => {
  const session = getActiveCloudSession();

  listRequest += 1;

  const request = listRequest;

  if (!session) {
    usePlanStore.getState().setPlans([], LoadState.IDLE);

    return;
  }

  usePlanStore.getState().setListState(LoadState.LOADING);

  const isLatest = (): boolean => isActiveCloudSession(session) && request === listRequest;

  try {
    const { plans } = await session.plans.list();

    if (isLatest()) {
      usePlanStore.getState().setPlans(plans, LoadState.READY);
    }
  } catch (error) {
    if (!isLatest()) {
      return;
    }

    // 읽지 못한 목록을 빈 목록으로 보이지 않게 오류 상태로 둔다
    usePlanStore.getState().setListState(LoadState.ERROR);

    const message = describePlanFailure(error, LIST_FAILED_MESSAGE);

    if (message) {
      showToast(message, ToastLevel.DANGER);
    }
  }
};

/** 현재 상태로 RoutePlan을 만든다. 경로가 없으면 null */
const buildCurrentPlan = (): RoutePlan | null => {
  const { mountain } = useExploreStore.getState();
  const route = useRouteStore.getState();

  if (!mountain) {
    showToast('먼저 산을 선택하세요.', ToastLevel.WARNING);

    return null;
  }

  if (route.path.length < 2) {
    showToast('경유점을 두 개 이상 찍어 경로를 만드세요.', ToastLevel.WARNING);

    return null;
  }

  if (isAnalysisPending()) {
    return null;
  }

  const now = new Date().toISOString();

  return {
    id: route.planId ?? createUuid(),
    name: truncateName(route.name.trim() || `${mountain.name} 산행 계획`),
    mountain,
    waypoints: route.waypoints.map((waypoint) => waypoint.point),
    path: route.path,
    departure: route.departure,
    memo: route.memo,
    createdAt: route.createdAt ?? now,
    updatedAt: now,
  };
};

/** 로그인 세션. 없으면 안내하고 null */
const requireSession = (): CloudSession | null => {
  const session = getActiveCloudSession();

  if (!session) {
    showToast(SIGN_IN_REQUIRED_MESSAGE, ToastLevel.WARNING);
  }

  return session;
};

const showPlanFailure = (session: CloudSession, error: unknown, fallback: string): void => {
  if (!isActiveCloudSession(session)) {
    return;
  }

  const message = describePlanFailure(error, fallback);

  if (message) {
    showToast(message, ToastLevel.DANGER);
  }
};

export const saveCurrentPlan = async (): Promise<void> => {
  const plan = buildCurrentPlan();
  const session = plan ? requireSession() : null;

  if (!plan || !session) {
    return;
  }

  try {
    const saved = await session.plans.save(plan);

    if (!isActiveCloudSession(session)) {
      return;
    }

    useRouteStore.getState().setPlanMeta({ planId: saved.id, createdAt: saved.createdAt, name: saved.name });
    showToast(`'${saved.name}' 계획을 저장했습니다.`, ToastLevel.SUCCESS);
    await refreshPlans();
  } catch (error) {
    showPlanFailure(session, error, SAVE_FAILED_MESSAGE);
  }
};

export const deletePlan = async (planId: string): Promise<void> => {
  const session = requireSession();

  if (!session) {
    return;
  }

  try {
    await session.plans.remove(planId);

    if (!isActiveCloudSession(session)) {
      return;
    }

    if (useRouteStore.getState().planId === planId) {
      useRouteStore.getState().setPlanMeta({ planId: null, createdAt: null });
    }

    showToast('계획을 삭제했습니다.', ToastLevel.SUCCESS);
    await refreshPlans();
  } catch (error) {
    showPlanFailure(session, error, DELETE_FAILED_MESSAGE);
  }
};

interface FixedRouteInput {
  mountain: Mountain;
  name: string;
  memo: string;
  departure: string | null;
  path: ElevatedPoint[];
  waypoints: GeoPoint[];
  /** 경로 고도를 그대로 쓸지 (false면 DEM에서 샘플링) */
  hasElevation: boolean;
  planId: string | null;
  createdAt: string | null;
}

/** 시작할 때 잡아 둔 세션(로그인 전이면 null)이 아직 그대로인지 — 바뀌었으면 스토어 쓰기·토스트를 하지 않는다 */
const isSameSession = (started: CloudSession | null): boolean => getActiveCloudSession() === started;

/**
 * 고정 경로를 상태에 올리고, 네트워크가 도착하면 경유점을 그래프에 다시 붙인다.
 * 도중에 계정이 바뀌면(로그아웃·전환) 멈추고 false를 돌려준다.
 */
const loadFixedRoute = async (input: FixedRouteInput, session: CloudSession | null): Promise<boolean> => {
  if (!isSameSession(session)) {
    return false;
  }

  const route = useRouteStore.getState();
  const { waypoints, legs } = splitPathAtWaypoints(input.path, input.waypoints);

  route.resetRoute();
  route.setEditing(false);
  route.setPlanMeta({
    planId: input.planId,
    createdAt: input.createdAt,
    name: input.name,
    memo: input.memo,
    ...(input.departure ? { departure: input.departure } : {}),
  });
  route.setGeometry({ waypoints, legs, sourcePath: input.hasElevation ? input.path : null });

  const selection = selectMountain(input.mountain, { keepRoute: true, fly: false });

  fitToPath(input.path);
  useSelectionStore.getState().select({ type: ObjectType.ROUTE, id: 'route' });
  await analyzeRoute();
  await selection;

  if (!isSameSession(session)) {
    return false;
  }

  reattachWaypointsToGraph();
  // 네트워크가 도착했으니 sac_scale 등 네트워크 의존 지표를 다시 계산한다
  await analyzeRoute();

  return isSameSession(session);
};

export const loadPlan = async (plan: RoutePlan): Promise<void> => {
  const session = getActiveCloudSession();
  const isLoaded = await loadFixedRoute(
    {
      mountain: plan.mountain,
      name: plan.name,
      memo: plan.memo,
      departure: plan.departure,
      path: plan.path,
      waypoints: plan.waypoints,
      hasElevation: plan.path.some((point) => point.elevation !== 0),
      planId: plan.id,
      createdAt: plan.createdAt,
    },
    session,
  );

  if (isLoaded) {
    showToast(`'${plan.name}' 계획을 불러왔습니다.`, ToastLevel.SUCCESS);
  }
};

export const exportCurrentGpx = async (): Promise<void> => {
  const plan = buildCurrentPlan();

  if (!plan) {
    return;
  }

  try {
    const savedPath = await window.hike.exportGpx(plan);

    if (savedPath) {
      showToast(`GPX를 저장했습니다: ${savedPath}`, ToastLevel.SUCCESS);
    }
  } catch (error) {
    showToast(toErrorMessage(error, 'GPX를 내보내지 못했습니다.'), ToastLevel.DANGER);
  }
};

const findHighestPoint = (path: ElevatedPoint[]): ElevatedPoint | undefined =>
  path.reduce<ElevatedPoint | undefined>(
    (highest, point) => (!highest || point.elevation > highest.elevation ? point : highest),
    undefined,
  );

/** 경로 근처의 큐레이션 산을 찾고, 없으면 경로 최고점으로 임시 산을 만든다 */
const resolveMountainForPath = (path: ElevatedPoint[], name: string): Mountain => {
  const highest = findHighestPoint(path) ?? path[0]!;
  const anchor = path.some((point) => point.elevation !== 0) ? highest : path[Math.floor(path.length / 2)]!;
  const nearest = MOUNTAINS.map((mountain) => ({
    mountain,
    distance: computeDistance(mountain.summit, anchor),
  })).sort((a, b) => a.distance - b.distance)[0];

  if (nearest && nearest.distance <= NEAREST_MOUNTAIN_RADIUS_METERS) {
    return nearest.mountain;
  }

  return {
    id: `gpx-${createUuid()}`,
    name: name || 'GPX 경로',
    elevation: Math.round(highest.elevation),
    region: '가져온 경로',
    summit: { lng: anchor.lng, lat: anchor.lat },
  };
};

export const importGpxRoute = async (): Promise<void> => {
  const session = getActiveCloudSession();
  let xml: string | null;

  try {
    xml = await window.hike.importGpx();
  } catch (error) {
    if (isSameSession(session)) {
      showToast(toErrorMessage(error, 'GPX 파일을 열지 못했습니다.'), ToastLevel.DANGER);
    }

    return;
  }

  if (!xml || !isSameSession(session)) {
    return;
  }

  try {
    const parsed = parseGpx(xml);
    const name = truncateName(parsed.name);

    if (parsed.path.length < 2) {
      showToast('GPX에 트랙 포인트가 두 개 이상 필요합니다.', ToastLevel.WARNING);

      return;
    }

    const hasElevation = parsed.path.some((point) => point.elevation !== 0);

    const isLoaded = await loadFixedRoute(
      {
        mountain: resolveMountainForPath(parsed.path, name),
        name,
        memo: '',
        departure: null,
        path: parsed.path,
        waypoints: parsed.waypoints,
        hasElevation,
        planId: null,
        createdAt: null,
      },
      session,
    );

    if (isLoaded) {
      showToast(
        hasElevation ? 'GPX 경로를 불러왔습니다.' : 'GPX 경로를 불러왔습니다. 고도는 DEM에서 샘플링했습니다.',
        ToastLevel.SUCCESS,
      );
    }
  } catch (error) {
    if (isSameSession(session)) {
      showToast(toErrorMessage(error, 'GPX 파일을 해석하지 못했습니다.'), ToastLevel.DANGER);
    }
  }
};
