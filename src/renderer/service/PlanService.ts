import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import type { Mountain } from '@shared/model/Mountain';
import { PLAN_NAME_MAX_LENGTH } from '@shared/model/PlanLimits';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import { toEastWestTrailMountainId } from '@shared/domain/eastwesttrail/EastWestTrail';
import { computeDistance } from '@shared/domain/geo/GeoMath';
import { parseGpx } from '@shared/domain/gpx/GpxCodec';
import { hasPathElevation } from '@shared/domain/route/PathElevation';
import { normalizeTimetableSettings } from '@shared/domain/route/TimetableSettingsRules';
import { FREE_PLAN_LIMIT } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { GPX_MOUNTAIN_ID_PREFIX } from '@shared/cloud/MountainCodec';
import type { OpenedSharedPlan } from '@shared/share/PlanShareCodec';
import { PlanShareRole } from '@shared/share/PlanShareRole';
import { createUuid } from '@shared/util/Uuid';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { reportCloudError } from '@renderer/cloud/CloudErrorReporter';
import { CloudRequestError, describeCloudFailure } from '@renderer/cloud/CloudRequestError';
import type { CloudSession } from '@renderer/cloud/CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from '@renderer/cloud/CloudSession';
import type { LoginDraft } from '@renderer/cloud/LoginDraft';
import { PLAN_LOGIN_REASON } from '@renderer/cloud/LoginReason';
import { getPlanShareRepository } from '@renderer/cloud/PlanShareAccess';
import { discardPlanSharePending, readPlanSharePendingStorage } from '@renderer/cloud/PlanSharePending';
import { ensureFeatureAvailable, isFeatureAvailable, showFreePlanLimit } from '@renderer/cloud/SubscriptionService';
import { MOUNTAINS } from '@renderer/data/Mountains';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { PlanSaveTarget } from '@renderer/model/PlanSaveTarget';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { fitToPath } from '@renderer/map/CameraMoves';
import { useAccountStore } from '@renderer/state/AccountStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFeaturedCourseStore } from '@renderer/state/FeaturedCourseStore';
import { buildCourseDeparture } from '@renderer/ui/compact/CompactDisplay';
import type { CurrentPlanShare } from '@renderer/state/PlanShareStore';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { showToast } from '@renderer/state/ToastStore';
import { formatEastWestTrailLoadedMessage } from '@renderer/util/EastWestTrailFormat';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import { PLAN_SHARE_SAVE_FAILED_MESSAGE, resolvePlanSaveTarget } from '@renderer/util/PlanShareDisplay';
import { buildEastWestTrailRoute } from './EastWestTrailPlan';
import { selectMountain } from './MountainService';
import { splitPathAtWaypoints } from './RouteGeometry';
import { beginRouteLoad } from './RouteLoadGeneration';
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

const LIST_FAILED_MESSAGE = '저장된 계획 목록을 불러오지 못했습니다.';
const SAVE_FAILED_MESSAGE = '계획을 저장하지 못했습니다.';
const DELETE_FAILED_MESSAGE = '계획을 삭제하지 못했습니다.';

/**
 * 계정 저장소 실패 안내. 저장소가 호출마다 돌려준 분류(한도 초과·만료 등)를 쓰고,
 * 인증 만료면 로그아웃(비로그인 상태 + 로그인 창)으로 보낸다(null). 서버 오류가 아니면(입력 검증 실패 등) 원래 문구.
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
    const { plans, corruptedIds } = await session.plans.list();

    if (isLatest()) {
      usePlanStore.getState().setPlans(plans, LoadState.READY, corruptedIds);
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
    // 시간표 설정은 잠긴 계정에서도 그대로 저장한다 (F27-E — 다시 구독하면 그대로)
    timetable: normalizeTimetableSettings(route.timetable, route.waypoints.length),
  };
};

/** 로그인 세션. 없으면 맥락 안내와 함께 로그인 창을 열고 null (F12-A) */
const requireSession = (): CloudSession | null => {
  const session = getActiveCloudSession();

  if (!session) {
    useAccountStore.getState().openLoginDialog(PLAN_LOGIN_REASON);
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

/** 계정 목록에 아직 없는 계획(새 저장)인지. 기존 계획의 수정은 한도와 관계없다 */
const isNewPlan = (planId: string): boolean => !usePlanStore.getState().plans.some((plan) => plan.id === planId);

/**
 * 저장 전에 미리 알 수 있는 무료 한도: 구독 상태와 계획 목록을 모두 읽었고, 구독자가 아니며, 새 계획이 한도를 넘길 때.
 * 어느 하나라도 확실하지 않으면 막지 않는다 — 서버(plans_row_limit)가 최종 기준이다.
 */
const isFreeLimitReached = (planId: string): boolean =>
  useSubscriptionStore.getState().loadState === LoadState.READY &&
  usePlanStore.getState().listState === LoadState.READY &&
  !isFeatureAvailable(PaidFeature.EXTENDED_PLAN_LIMIT) &&
  usePlanStore.getState().plans.length >= FREE_PLAN_LIMIT &&
  isNewPlan(planId);

/** 서버가 개수 한도로 거부했을 때: 구독자가 아니면 무료 한도 안내, 구독자면 기존 안내 */
const showSaveFailure = (session: CloudSession, error: unknown): void => {
  if (
    isActiveCloudSession(session) &&
    error instanceof CloudRequestError &&
    error.kind === CloudErrorKind.LIMIT_EXCEEDED &&
    !isFeatureAvailable(PaidFeature.EXTENDED_PLAN_LIMIT)
  ) {
    showFreePlanLimit();

    return;
  }

  showPlanFailure(session, error, SAVE_FAILED_MESSAGE);
};

/**
 * 읽기 전용 공유 계획을 내 계획으로 복사할 때의 계획: 공유 계획의 id를 그대로 쓰지 않는다 (같으면 새 id).
 * 공유받은 계획은 경로의 planId를 비워 두고 열므로 보통 이미 새 id다 — 이 검사는 안전장치다.
 */
export const toPlanCopy = (plan: RoutePlan, sharedPlanId: string): RoutePlan =>
  plan.id === sharedPlanId ? { ...plan, id: createUuid() } : plan;

/** 수정 가능한 공유 계획을 공유 저장 rpc로 덮어쓴다 (F31 — 나중 저장이 덮어쓴다). 로그인이 필요하다 */
const saveSharedCurrentPlan = async (share: CurrentPlanShare): Promise<void> => {
  const built = buildCurrentPlan();
  const session = built ? requireSession() : null;

  if (!built || !session) {
    return;
  }

  try {
    const repository = await getPlanShareRepository();

    if (!repository) {
      showToast(PLAN_SHARE_SAVE_FAILED_MESSAGE, ToastLevel.DANGER);

      return;
    }

    // 서버가 id를 원래 계획 id로 덮어쓴다. 보내기 전에도 저장 때와 같은 규칙으로 검증한다
    const plan = validateRoutePlan({ ...built, id: share.planId });
    const updatedAt = await repository.save(share.token, plan);

    if (!isActiveCloudSession(session)) {
      return;
    }

    usePlanShareStore.getState().updateCurrent(share.token, { updatedAt });
    trackEvent(AnalyticsEvent.PLAN_SAVE, { target: 'shared' });
    showToast(`'${plan.name}' 공유 계획을 저장했습니다. 모두에게 반영됩니다.`, ToastLevel.SUCCESS);
  } catch (error) {
    // 편집 권한이 없어졌으면(링크 끔·새로 만듦) 읽기 전용으로 바꿔 다음 저장은 내 계획으로 복사한다
    if (error instanceof CloudRequestError && error.kind === CloudErrorKind.SHARE_FORBIDDEN) {
      usePlanShareStore.getState().updateCurrent(share.token, { role: PlanShareRole.VIEW });
    }

    showPlanFailure(session, error, PLAN_SHARE_SAVE_FAILED_MESSAGE);
  }
};

/**
 * 저장(⌘/Ctrl+S·저장 버튼). 공유받은 계획이면(F31): 수정 가능 → 공유 저장, 읽기 전용 → 새 id로 내 계획에 복사
 * (기존 저장 흐름·한도·로그인 요구 그대로). 주인이 자기 링크를 열었거나 공유받은 계획이 아니면 평소 저장.
 */
export const saveCurrentPlan = async (): Promise<void> => {
  const share = usePlanShareStore.getState().current;
  const target = resolvePlanSaveTarget(share);

  if (target === PlanSaveTarget.SHARED && share) {
    await saveSharedCurrentPlan(share);

    return;
  }

  const built = buildCurrentPlan();
  const plan = built && target === PlanSaveTarget.COPY && share ? toPlanCopy(built, share.planId) : built;
  const session = plan ? requireSession() : null;

  if (!plan || !session) {
    return;
  }

  if (isFreeLimitReached(plan.id)) {
    showFreePlanLimit();

    return;
  }

  try {
    const saved = await session.plans.save(plan);

    if (!isActiveCloudSession(session)) {
      return;
    }

    if (target === PlanSaveTarget.COPY) {
      // 이제 내 계획이다 — 공유 상태를 지운다
      usePlanShareStore.getState().clearCurrent();
    }

    useRouteStore.getState().setPlanMeta({ planId: saved.id, createdAt: saved.createdAt, name: saved.name });
    trackEvent(AnalyticsEvent.PLAN_SAVE, { target: target === PlanSaveTarget.COPY ? 'copy' : 'own' });
    showToast(
      target === PlanSaveTarget.COPY
        ? `'${saved.name}' 계획을 내 계획으로 복사했습니다.`
        : `'${saved.name}' 계획을 저장했습니다.`,
      ToastLevel.SUCCESS,
    );
    await refreshPlans();
  } catch (error) {
    showSaveFailure(session, error);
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
  /** 저장된 시간표 설정 (F27). 없으면(옛 계획·GPX·동서트레일) 기본값 */
  timetable?: TimetableSettings;
  /** 링크로 공유받은 계획이면 그 공유 상태 (F31). 없으면 공유 상태를 지운다 */
  share?: CurrentPlanShare | null;
  /** 최근 본 산에 기록할지 (기본 true — 공유받은 계획은 false, F31) */
  shouldRecordRecent?: boolean;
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

  // 다른 계획을 열면 아직 도착하지 않은 공유 링크 응답과 로그인 뒤 다시 열 표지는 버린다 (F31)
  beginRouteLoad();
  discardPlanSharePending(readPlanSharePendingStorage());
  // 다른 계획을 열면 인기 코스 표시를 지운다 (인기 코스는 loadFeaturedCourse가 열고 나서 다시 표시한다 — F33)
  useFeaturedCourseStore.getState().setOpenedCourseId(null);

  const route = useRouteStore.getState();
  const { waypoints, legs } = splitPathAtWaypoints(input.path, input.waypoints);

  route.resetRoute();
  route.setEditing(false);
  // 다른 계획을 열면 공유 상태는 그 계획의 것으로 바뀐다 (공유받은 계획이 아니면 지운다)
  usePlanShareStore.getState().setCurrent(input.share ?? null);
  route.setPlanMeta({
    planId: input.planId,
    createdAt: input.createdAt,
    name: input.name,
    memo: input.memo,
    ...(input.departure ? { departure: input.departure } : {}),
  });
  route.setGeometry(
    { waypoints, legs, sourcePath: input.hasElevation ? input.path : null },
    normalizeTimetableSettings(input.timetable, waypoints.length),
  );

  const selection = selectMountain(input.mountain, {
    keepRoute: true,
    fly: false,
    shouldRecordRecent: input.shouldRecordRecent ?? true,
  });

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

/**
 * 인기 코스를 지도에 연다 (F33). 내 계획이 아니므로 planId·공유 상태 없이, 최근 본 산에 기록하지 않고 연다.
 * 여는 즉시 openedCourseId를 표시하고, 다 열지 못했으면(계정 전환 등) false
 */
export const loadFeaturedCourse = async (course: FeaturedCourse): Promise<boolean> => {
  const { plan } = course;
  const loading = loadFixedRoute(
    {
      mountain: plan.mountain,
      name: course.title,
      memo: '',
      departure: buildCourseDeparture(new Date()),
      path: plan.path,
      waypoints: plan.waypoints,
      hasElevation: hasPathElevation(plan.path),
      planId: null,
      createdAt: null,
      timetable: plan.timetable,
      shouldRecordRecent: false,
    },
    getActiveCloudSession(),
  );

  useFeaturedCourseStore.getState().setOpenedCourseId(course.id);

  return loading;
};

/**
 * 로그인 전에 열려 있던 경로를 보관본으로 만든다 (웹 소셜 로그인은 페이지를 떠났다 돌아온다).
 * 경로가 없으면 null. 공유받은 계획을 보고 있었으면 null(로그인 뒤 공유 링크 표지가 다시 연다 — F31).
 * 분석 중이면 분석 결과 대신 지금 형상(고도 없음)을 담는다 — 다시 열 때 고도를 새로 읽는다
 */
export const buildLoginDraft = (): LoginDraft | null => {
  const { mountain } = useExploreStore.getState();
  const route = useRouteStore.getState();

  if (!mountain || route.waypoints.length < 2 || usePlanShareStore.getState().current !== null) {
    return null;
  }

  const isAnalyzed = route.analysisState !== LoadState.LOADING && route.path.length >= 2;
  const path: ElevatedPoint[] = isAnalyzed
    ? route.path
    : route.legs
        .flat()
        // 구간이 맞닿는 점은 앞 구간의 끝과 뒤 구간의 처음에 두 번 들어 있다
        .filter((point, index, points) => {
          const previous = points[index - 1];

          return !previous || previous.lng !== point.lng || previous.lat !== point.lat;
        })
        .map((point) => ({ lng: point.lng, lat: point.lat, elevation: 0 }));

  if (path.length < 2) {
    return null;
  }

  const now = new Date().toISOString();

  return {
    plan: {
      id: route.planId ?? createUuid(),
      name: truncateName(route.name),
      mountain,
      waypoints: route.waypoints.map((waypoint) => waypoint.point),
      path,
      departure: route.departure,
      memo: route.memo,
      createdAt: route.createdAt ?? now,
      updatedAt: now,
      timetable: normalizeTimetableSettings(route.timetable, route.waypoints.length),
    },
    featuredCourseId: useFeaturedCourseStore.getState().openedCourseId,
  };
};

/**
 * 로그인 전에 열려 있던 경로를 다시 연다 (저장하지 않은 새 경로로 — planId 없음).
 * 인기 코스였고 목록에 그 코스가 있으면 인기 코스로 연다(F33). 열었으면 true
 */
export const loadLoginDraft = async (draft: LoginDraft): Promise<boolean> => {
  const course = useFeaturedCourseStore.getState().courses.find((item) => item.id === draft.featuredCourseId);

  if (course) {
    return loadFeaturedCourse(course);
  }

  const { plan } = draft;

  return loadFixedRoute(
    {
      mountain: plan.mountain,
      name: plan.name,
      memo: plan.memo,
      departure: plan.departure,
      path: plan.path,
      waypoints: plan.waypoints,
      hasElevation: hasPathElevation(plan.path),
      planId: null,
      createdAt: null,
      timetable: plan.timetable,
    },
    getActiveCloudSession(),
  );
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
      hasElevation: hasPathElevation(plan.path),
      planId: plan.id,
      createdAt: plan.createdAt,
      timetable: plan.timetable,
    },
    session,
  );

  if (isLoaded) {
    showToast(`'${plan.name}' 계획을 불러왔습니다.`, ToastLevel.SUCCESS);
  }
};

/**
 * 링크로 연 공유 계획을 지도에 연다 (F31 — opened.plan은 validateRoutePlan으로 검증된 계획).
 * 주인이 자기 링크를 열었으면 내 계획처럼 연다(평소 저장). 그 밖에는 경로의 planId를 비워 두고(내 저장소에 공유 계획 id로 쓰지 않게)
 * 공유 상태를 스토어에 둔다. 열었으면 true
 */
export const loadSharedPlan = async (opened: OpenedSharedPlan, token: string): Promise<boolean> => {
  const { plan } = opened;
  const share: CurrentPlanShare | null = opened.isOwner
    ? null
    : {
        token,
        role: opened.role,
        needsLogin: opened.needsLogin,
        isEditorFull: opened.isEditorFull,
        isOwner: false,
        canJoin: opened.canJoin,
        planId: plan.id,
        updatedAt: opened.updatedAt,
      };
  const isLoaded = await loadFixedRoute(
    {
      mountain: plan.mountain,
      name: plan.name,
      memo: plan.memo,
      departure: plan.departure,
      path: plan.path,
      waypoints: plan.waypoints,
      hasElevation: hasPathElevation(plan.path),
      planId: opened.isOwner ? plan.id : null,
      createdAt: plan.createdAt,
      timetable: plan.timetable,
      share,
      // 남의 계획의 산은 내 최근 본 산에 남기지 않는다 (주인이 자기 링크를 열면 기록)
      shouldRecordRecent: opened.isOwner,
    },
    getActiveCloudSession(),
  );

  if (isLoaded) {
    showToast(
      opened.isOwner ? `'${plan.name}' 계획을 불러왔습니다.` : `공유받은 '${plan.name}' 계획을 열었습니다.`,
      ToastLevel.SUCCESS,
    );
  }

  return isLoaded;
};

/** GPX 내보내기 (Plus 전용 — 구독자가 아니면 구독 화면을 연다). 가져오기는 무료 */
export const exportCurrentGpx = async (): Promise<void> => {
  if (!ensureFeatureAvailable(PaidFeature.EXPORT)) {
    return;
  }

  const plan = buildCurrentPlan();

  if (!plan) {
    return;
  }

  try {
    const savedPath = await window.hike.exportGpx(plan);

    if (savedPath) {
      trackEvent(AnalyticsEvent.GPX_EXPORT);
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
    id: `${GPX_MOUNTAIN_ID_PREFIX}${createUuid()}`,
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

    const hasElevation = hasPathElevation(parsed.path);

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

/**
 * 동서트레일 구간을 경로로 연다 (F19). GPX 가져오기와 같은 고정 경로 로드 — 고도는 DEM에서 샘플링하고,
 * 웨이포인트는 시작·끝 두 점, 산은 임시 산(`ewt-N`), 지도는 구간 전체가 보이게 맞춘다.
 * 이미 열린 구간(현재 산 id가 `ewt-N`)이고 경로가 남아 있으면 경로를 다시 만들지 않고 지도만 맞춘다(이름·메모·출발 시각·저장 연결 유지).
 * 경로를 지운 뒤에는 산 id만 남아 있어도 경로를 다시 만든다.
 */
export const openEastWestTrailSection = async (section: EastWestTrailSection): Promise<void> => {
  const route = buildEastWestTrailRoute(section);
  const { waypoints, path } = useRouteStore.getState();
  const isSectionOpen = useExploreStore.getState().mountain?.id === toEastWestTrailMountainId(section.number);
  const hasRoute = waypoints.length > 0 || path.length > 0;

  if (isSectionOpen && hasRoute) {
    fitToPath(route.path);

    return;
  }

  const session = getActiveCloudSession();

  try {
    const isLoaded = await loadFixedRoute(
      {
        mountain: route.mountain,
        name: truncateName(route.name),
        memo: '',
        departure: null,
        path: route.path,
        waypoints: route.waypoints,
        hasElevation: false,
        planId: null,
        createdAt: null,
      },
      session,
    );

    if (isLoaded) {
      showToast(formatEastWestTrailLoadedMessage(section), ToastLevel.SUCCESS);
    }
  } catch (error) {
    if (isSameSession(session)) {
      showToast(toErrorMessage(error, '동서트레일 구간을 열지 못했습니다.'), ToastLevel.DANGER);
    }
  }
};
