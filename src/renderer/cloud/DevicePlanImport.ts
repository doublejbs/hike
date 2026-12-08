import { canUseFeature } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { PLAN_LIMIT, selectPlansToImport } from '@shared/cloud/PlanMerge';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { DeviceImportStatus } from '@renderer/model/DeviceImportStatus';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useDeviceImportStore } from '@renderer/state/DeviceImportStore';
import { selectCurrentEntitlement, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { showToast } from '@renderer/state/ToastStore';
import { reportCloudError } from './CloudErrorReporter';
import type { CloudPlanList } from './CloudPlanLibrary';
import { describeCloudFailure } from './CloudRequestError';
import type { CloudSession } from './CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from './CloudSession';
import { ensureSubscriptionLoaded, loadSubscription, showFreePlanLimit } from './SubscriptionService';

/** 계정별 "기기 계획 가져오기를 처리했다" 플래그 키 접두사 (localStorage) */
const FLAG_KEY_PREFIX = 'ridgeline.device-plan-import.v1:';
const FLAG_VALUE = 'done';
const DEVICE_READ_FAILED_MESSAGE = '기기에 저장된 계획을 읽지 못했습니다.';
const REMOTE_READ_FAILED_MESSAGE = '계정의 계획 목록을 확인하지 못해 가져오기를 멈췄습니다.';
const UPLOAD_FAILED_MESSAGE = '계획을 계정으로 가져오지 못했습니다.';

/** 플래그 저장소 (localStorage의 필요한 부분) */
export interface FlagStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface DevicePlanImportDependencies {
  /** 기기(데스크탑 파일·웹 IndexedDB)에 저장된 계획 */
  listDevicePlans: () => Promise<RoutePlan[]>;
  /** 쓸 수 없으면 null (플래그 없이 매번 확인한다) */
  storage: FlagStorage | null;
}

const readLocalStorage = (): FlagStorage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const createDefaultDependencies = (): DevicePlanImportDependencies => ({
  listDevicePlans: () => window.hike.listPlans(),
  storage: readLocalStorage(),
});

export const toDeviceImportFlagKey = (userId: string): string => `${FLAG_KEY_PREFIX}${userId}`;

const isHandled = (storage: FlagStorage | null, userId: string): boolean => {
  try {
    const value = storage?.getItem(toDeviceImportFlagKey(userId)) ?? null;

    return value !== null;
  } catch {
    return false;
  }
};

const markHandled = (storage: FlagStorage | null, userId: string): void => {
  try {
    storage?.setItem(toDeviceImportFlagKey(userId), FLAG_VALUE);
  } catch {
    // 저장소를 쓸 수 없으면 다음 로그인 때 다시 묻는다
  }
};

/** 지금 계정의 계획 한도 */
interface PlanQuota {
  /** 권한으로 정한 한도. 구독 상태를 모르면 null (안내에 숫자를 단정하지 않는다) */
  limit: number | null;
  /** 무료 한도로 판정했는지 (구독자·베타 개방이면 아님. 서버가 한도로 거부하면 무료 한도 안내·구독 화면) */
  isFree: boolean;
}

/** 구독 상태를 읽었으면 그 권한의 한도(무료 3·구독 200), 읽지 못했으면 모름(null) */
const resolvePlanQuota = (): PlanQuota => {
  const state = useSubscriptionStore.getState();

  if (state.loadState !== LoadState.READY) {
    return { limit: null, isFree: false };
  }

  const entitlement = selectCurrentEntitlement(state, Date.now());

  return {
    limit: entitlement.planLimit,
    isFree: !canUseFeature(entitlement, PaidFeature.EXTENDED_PLAN_LIMIT),
  };
};

/**
 * 서버가 개수 한도로 거부했을 때의 권한. 이미 알면 그대로, 모르면 구독 상태를 한 번 다시 읽어 판정한다
 * (그래도 모르면 숫자 없이 한도에 걸린 사실만 안내한다).
 */
const resolveQuotaAfterLimit = async (quota: PlanQuota): Promise<PlanQuota> => {
  if (quota.limit !== null) {
    return quota;
  }

  await loadSubscription();

  return resolvePlanQuota();
};

/**
 * 로그인 후 한 번: 기기에 계획이 있고 이 계정에서 아직 처리하지 않았으면 배너를 띄운다.
 * 구독 상태를 아직 읽지 않았으면 읽기가 끝난 뒤에 제안한다 (한도 안내가 권한과 맞게).
 */
export const checkDevicePlanImport = async (
  dependencies: DevicePlanImportDependencies = createDefaultDependencies(),
): Promise<void> => {
  const session = getActiveCloudSession();
  const store = useDeviceImportStore.getState();

  if (!session || isHandled(dependencies.storage, session.userId)) {
    store.hide();

    return;
  }

  await ensureSubscriptionLoaded();

  if (!isActiveCloudSession(session)) {
    return;
  }

  let devicePlans: RoutePlan[];

  try {
    devicePlans = await dependencies.listDevicePlans();
  } catch {
    // 기기 저장소를 읽지 못하면 배너를 띄우지 않는다
    return;
  }

  if (!isActiveCloudSession(session)) {
    return;
  }

  if (devicePlans.length === 0) {
    useDeviceImportStore.getState().hide();
  } else {
    useDeviceImportStore.getState().offer(devicePlans.length);
  }
};

interface ImportSummary {
  /** 한도 (모르면 null — 숫자를 넣지 않는다) */
  limit: number | null;
  uploaded: number;
  skipped: number;
  /** 첫 실패로 올리지 못한 개수 */
  notUploaded: number;
  /** 첫 실패의 분류 (실패가 없으면 null) */
  failureKind: CloudErrorKind | null;
}

const buildSummary = ({ limit, uploaded, skipped, notUploaded, failureKind }: ImportSummary): string => {
  const parts = [uploaded > 0 ? `계획 ${uploaded}개를 계정으로 가져왔습니다.` : '가져올 새 계획이 없습니다.'];
  const limitText = limit === null ? '개수 한도' : `개수 한도 ${limit}개`;

  if (skipped > 0) {
    parts.push(`${skipped}개는 건너뛰었습니다(계정에 같거나 더 최신인 계획이 있거나 ${limitText} 초과).`);
  }

  if (notUploaded > 0 && failureKind === CloudErrorKind.LIMIT_EXCEEDED) {
    const limitSuffix = limit === null ? '' : `(${limit}개)`;

    parts.push(
      `${notUploaded}개는 계정의 계획 개수 한도${limitSuffix}에 걸려 가져오지 못했습니다. 기존 계획을 정리한 뒤 다시 가져와 주세요.`,
    );
  } else if (notUploaded > 0) {
    parts.push(`${notUploaded}개는 오류로 가져오지 못했습니다.`);
  }

  return parts.join(' ');
};

interface UploadResult {
  uploaded: number;
  failure: unknown;
  /** 도중에 계정이 바뀌어 멈췄는지 (결과를 화면에 반영하지 않는다) */
  isAborted: boolean;
}

/**
 * 순서대로 올리다가 처음 실패하면 멈춘다(네트워크·한도·만료는 뒤의 계획도 실패한다).
 * 요청 직전과 직후마다 계정이 바뀌었는지 확인하고, 바뀌었으면 곧바로 멈춘다.
 */
const uploadPlans = async (session: CloudSession, plans: RoutePlan[]): Promise<UploadResult> => {
  let uploaded = 0;

  for (const plan of plans) {
    if (!isActiveCloudSession(session)) {
      return { uploaded, failure: null, isAborted: true };
    }

    try {
      // updatedAt을 보존해야 다른 기기와 비교한 "더 최신" 판정이 유지된다(save는 지금 시각으로 바꾼다)
      await session.plans.importPlan(plan);
    } catch (error) {
      return { uploaded, failure: error, isAborted: !isActiveCloudSession(session) };
    }

    uploaded += 1;

    if (!isActiveCloudSession(session)) {
      return { uploaded, failure: null, isAborted: true };
    }
  }

  return { uploaded, failure: null, isAborted: false };
};

/**
 * 기기 계획을 계정으로 가져온다. 같은 id는 updatedAt이 더 최신인 쪽을 남기고(selectPlansToImport),
 * 기기 쪽은 지우지 않는다. 서버 목록을 읽지 못하면 아무것도 올리지 않는다.
 * 하나라도 올렸거나 올릴 것이 없으면 계정별 플래그를 남긴다. 도중에 계정이 바뀌면 스토어를 건드리지 않고 멈춘다.
 */
export const importDevicePlans = async (
  onImported: () => Promise<void>,
  dependencies: DevicePlanImportDependencies = createDefaultDependencies(),
): Promise<void> => {
  const session = getActiveCloudSession();
  const store = useDeviceImportStore.getState();

  if (!session || store.status !== DeviceImportStatus.OFFERED) {
    return;
  }

  const offeredCount = store.count;

  store.setImporting();

  const restoreOffer = (): void => {
    if (isActiveCloudSession(session)) {
      useDeviceImportStore.getState().offer(offeredCount);
    }
  };

  let devicePlans: RoutePlan[];

  try {
    devicePlans = await dependencies.listDevicePlans();
  } catch {
    restoreOffer();

    if (isActiveCloudSession(session)) {
      showToast(DEVICE_READ_FAILED_MESSAGE, ToastLevel.DANGER);
    }

    return;
  }

  if (!isActiveCloudSession(session)) {
    return;
  }

  let remote: CloudPlanList;

  try {
    // 이 호출의 결과·오류만 본다 (다른 조회의 성공·실패와 섞이지 않는다)
    remote = await session.plans.list();
  } catch (error) {
    if (!isActiveCloudSession(session)) {
      return;
    }

    restoreOffer();

    if (reportCloudError(error) !== CloudErrorKind.AUTH_EXPIRED) {
      showToast(describeCloudFailure(error, REMOTE_READ_FAILED_MESSAGE), ToastLevel.DANGER);
    }

    return;
  }

  if (!isActiveCloudSession(session)) {
    return;
  }

  // 권한은 한 번만 판정해 고르기·안내에 같이 쓴다. 모르면 미리 줄이지 않고 구독자 한도로 고른 뒤 서버(plans_row_limit)에 맡긴다
  const quota = resolvePlanQuota();
  const selection = selectPlansToImport(devicePlans, remote.plans, quota.limit ?? PLAN_LIMIT, remote.rawCount);
  const { uploaded, failure, isAborted } = await uploadPlans(session, selection.toUpload);

  if (isAborted || !isActiveCloudSession(session)) {
    return;
  }

  const failureKind = failure === null ? null : reportCloudError(failure);
  const isLimitFailure = failureKind === CloudErrorKind.LIMIT_EXCEEDED;
  const resultQuota = isLimitFailure ? await resolveQuotaAfterLimit(quota) : quota;

  if (!isActiveCloudSession(session)) {
    return;
  }

  // 서버가 개수 한도로 거부했고 무료 계정이면 무료 한도 안내와 구독 화면 (PlanService 저장과 같은 경로)
  const isFreeLimitFailure = isLimitFailure && resultQuota.isFree;

  if (failure !== null && uploaded === 0) {
    restoreOffer();

    if (isFreeLimitFailure) {
      showFreePlanLimit();
    } else if (failureKind !== CloudErrorKind.AUTH_EXPIRED) {
      showToast(describeCloudFailure(failure, UPLOAD_FAILED_MESSAGE), ToastLevel.DANGER);
    }

    return;
  }

  markHandled(dependencies.storage, session.userId);
  useDeviceImportStore.getState().hide();
  showToast(
    buildSummary({
      limit: resultQuota.limit,
      uploaded,
      skipped: selection.skippedCount,
      notUploaded: selection.toUpload.length - uploaded,
      failureKind,
    }),
    failure === null ? ToastLevel.SUCCESS : ToastLevel.WARNING,
  );

  if (isFreeLimitFailure) {
    showFreePlanLimit();
  }

  await onImported();
};

/** 닫기: 이 계정에서는 다시 묻지 않는다 */
export const dismissDevicePlanImport = (
  dependencies: DevicePlanImportDependencies = createDefaultDependencies(),
): void => {
  const session = getActiveCloudSession();

  if (session) {
    markHandled(dependencies.storage, session.userId);
  }

  useDeviceImportStore.getState().hide();
};
