import { PaidFeature } from '@shared/billing/PaidFeature';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { PlanShareStatus, SharedPlanEntry } from '@shared/share/PlanShareCodec';
import { isPlanShareToken, parsePlanShareHash, stripPlanShareHash } from '@shared/share/PlanShareLink';
import { PlanShareRole } from '@shared/share/PlanShareRole';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { reportCloudError } from '@renderer/cloud/CloudErrorReporter';
import { CloudRequestError, describeCloudFailure } from '@renderer/cloud/CloudRequestError';
import type { CloudSession } from '@renderer/cloud/CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from '@renderer/cloud/CloudSession';
import { PLAN_SHARE_CREATE_LOGIN_REASON, PLAN_SHARE_EDIT_LOGIN_REASON } from '@renderer/cloud/LoginReason';
import { getPlanShareRepository } from '@renderer/cloud/PlanShareAccess';
import type { PlanSharePendingStorage } from '@renderer/cloud/PlanSharePending';
import { savePlanSharePending, takePlanSharePending } from '@renderer/cloud/PlanSharePending';
import type { PlanShareChange, PlanShareRepository } from '@renderer/cloud/PlanShareRepository';
import { ensureFeatureAvailable, openSubscriptionDialog } from '@renderer/cloud/SubscriptionService';
import { LoadState } from '@renderer/model/LoadState';
import { PlanShareAvailability } from '@renderer/model/PlanShareAvailability';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { useAccountStore } from '@renderer/state/AccountStore';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { usePlanStore } from '@renderer/state/PlanStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { showToast } from '@renderer/state/ToastStore';
import { toErrorMessage } from '@renderer/util/ErrorMessage';
import {
  PLAN_SHARE_COPIED_MESSAGE,
  PLAN_SHARE_COPY_FAILED_MESSAGE,
  PLAN_SHARE_JOIN_FAILED_MESSAGE,
  PLAN_SHARE_LEAVE_FAILED_MESSAGE,
  PLAN_SHARE_LIST_FAILED_MESSAGE,
  PLAN_SHARE_OPEN_FAILED_MESSAGE,
  PLAN_SHARE_REPLACE_CONFIRM_MESSAGE,
  PLAN_SHARE_SHARE_OFF_FAILED_MESSAGE,
  PLAN_SHARE_STATUS_FAILED_MESSAGE,
  PLAN_SHARE_UNSAVED_MESSAGE,
  PLAN_SHARE_UPDATE_FAILED_MESSAGE,
  resolvePlanShareAvailability,
} from '@renderer/util/PlanShareDisplay';
import { loadSharedPlan, refreshPlans } from './PlanService';
import { beginRouteLoad, isLatestRouteLoad } from './RouteLoadGeneration';

/**
 * 서버 실패 안내 문구. 인증 만료면 로그아웃(비로그인 상태 + 로그인 창)으로 보내고 null,
 * 구독 필요면 구독 화면도 연다. 서버 오류가 아니면 원래 문구.
 */
const describeShareFailure = (error: unknown, fallback: string): string | null => {
  if (!(error instanceof CloudRequestError)) {
    return toErrorMessage(error, fallback);
  }

  const kind = reportCloudError(error);

  if (kind === CloudErrorKind.AUTH_EXPIRED) {
    return null;
  }

  if (kind === CloudErrorKind.SUBSCRIPTION_REQUIRED) {
    openSubscriptionDialog();
  }

  return describeCloudFailure(error, fallback);
};

const showShareFailure = (error: unknown, fallback: string): void => {
  const message = describeShareFailure(error, fallback);

  if (message) {
    showToast(message, ToastLevel.DANGER);
  }
};

/** 저장소 (서버 설정이 없으면 null). 청크 로드 실패도 null로 — 호출한 쪽이 안내한다 */
const readRepository = async (): Promise<PlanShareRepository | null> => {
  try {
    return await getPlanShareRepository();
  } catch {
    return null;
  }
};

/** 시작할 때 잡아 둔 세션(로그인 전이면 null)이 아직 그대로인지 */
const isSameSession = (started: CloudSession | null): boolean => getActiveCloudSession() === started;

// ---------------------------------------------------------------------------
// 링크로 열기 (웹)
// ---------------------------------------------------------------------------

/**
 * 공유 링크를 연다. 토큰 형식이 틀렸거나(null) 없는 링크·꺼진 링크·검증 실패면 같은 안내.
 * 받은 계획은 PlanShareRepository가 validateRoutePlan으로 검증·정규화한 것이고, 기존 "계획 불러오기"와 같은 경로로 연다.
 * 수정 링크라도 편집자로 등록하지 않는다(이미 편집자가 아니면 "수정 참여" 배너). 응답을 기다리는 사이 다른 계획·링크를 열었으면 응답을 버린다.
 */
export const openPlanShareLink = async (token: string | null): Promise<void> => {
  const session = getActiveCloudSession();
  const generation = beginRouteLoad();
  const isLatest = (): boolean => isSameSession(session) && isLatestRouteLoad(generation);

  if (!isPlanShareToken(token)) {
    showToast(PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER);

    return;
  }

  const repository = await readRepository();

  if (!repository) {
    showToast(PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER);

    return;
  }

  if (!isLatest()) {
    return;
  }

  try {
    const opened = await repository.open(token);

    if (!isLatest()) {
      return;
    }

    if (!opened) {
      showToast(PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER);

      return;
    }

    if (await loadSharedPlan(opened, token)) {
      trackEvent(AnalyticsEvent.PLAN_SHARE_OPEN);
    }
  } catch (error) {
    if (!isLatest()) {
      return;
    }

    if (error instanceof CloudRequestError && reportCloudError(error) === CloudErrorKind.AUTH_EXPIRED) {
      return;
    }

    showToast(PLAN_SHARE_OPEN_FAILED_MESSAGE, ToastLevel.DANGER);
  }
};

/**
 * 지금 연 공유 링크를 다시 불러 권한만 갱신한다. 지도(편집 중인 경로)는 다시 불러오지 않는다.
 * shouldJoin이면 수정 링크의 편집자로 등록한다. 주인이 자기 링크를 열었던 것이면 내 계획으로 연결하고 공유 상태를 지운다.
 */
const reopenCurrentPlanShare = async (shouldJoin: boolean): Promise<void> => {
  const current = usePlanShareStore.getState().current;
  const session = getActiveCloudSession();

  if (!current || !session) {
    return;
  }

  const repository = await readRepository();

  if (!repository) {
    return;
  }

  try {
    const opened = await repository.open(current.token, shouldJoin);

    if (!isActiveCloudSession(session) || usePlanShareStore.getState().current?.token !== current.token) {
      return;
    }

    if (!opened) {
      // 그 사이 링크가 꺼졌다 — 읽기 전용으로 두고 저장은 내 계획으로 복사한다
      usePlanShareStore
        .getState()
        .updateCurrent(current.token, { role: PlanShareRole.VIEW, needsLogin: false, canJoin: false });

      return;
    }

    if (opened.isOwner) {
      usePlanShareStore.getState().clearCurrent();
      useRouteStore.getState().setPlanMeta({ planId: opened.plan.id, createdAt: opened.plan.createdAt });

      return;
    }

    usePlanShareStore.getState().updateCurrent(current.token, {
      role: opened.role,
      needsLogin: opened.needsLogin,
      isEditorFull: opened.isEditorFull,
      canJoin: opened.canJoin,
      updatedAt: opened.updatedAt,
    });

    if (opened.role === PlanShareRole.EDIT && current.role !== PlanShareRole.EDIT) {
      showToast('이제 이 공유 계획을 수정할 수 있습니다.', ToastLevel.SUCCESS);
    }
  } catch (error) {
    if (isActiveCloudSession(session)) {
      showShareFailure(error, shouldJoin ? PLAN_SHARE_JOIN_FAILED_MESSAGE : PLAN_SHARE_OPEN_FAILED_MESSAGE);
    }
  }
};

/**
 * 로그인한 뒤(비로그인 → 로그인 전환) 지금 연 공유 링크의 권한만 갱신한다.
 * 편집자로 자동 등록하지 않는다 — 수정 링크면 "수정 참여" 배너가 보이고, 이미 편집자면 수정 가능.
 */
export const refreshCurrentPlanShare = async (): Promise<void> => {
  await reopenCurrentPlanShare(false);
};

/** 배너의 "수정 참여": 지금 연 수정 링크의 편집자로 등록한다 (편집자가 가득 찼으면 읽기 전용 그대로) */
export const joinCurrentPlanShare = async (): Promise<void> => {
  await reopenCurrentPlanShare(true);
};

/**
 * 배너의 "로그인": 웹 로그인은 페이지를 떠났다 돌아오므로 이 탭에 수정 링크 토큰을 저장 시각과 함께 표지로 남기고 로그인 창을 연다.
 * (주소에는 다시 넣지 않는다 — 돌아온 뒤 로그인 상태면 takePendingPlanShareToken으로 꺼내 다시 연다.
 * 로그인 창을 닫거나 다른 계획을 열면 표지를 지우고, 10분이 지난 표지는 버린다)
 */
export const requestPlanShareEditLogin = (
  storage: PlanSharePendingStorage | null,
  now = Date.now(),
): void => {
  const current = usePlanShareStore.getState().current;

  if (current?.needsLogin) {
    savePlanSharePending(storage, current.token, now);
  }

  useAccountStore.getState().openLoginDialog(PLAN_SHARE_EDIT_LOGIN_REASON);
};

/**
 * 로그인을 거쳐 돌아온 탭의 수정 링크 토큰을 꺼낸다 (한 번만 — 꺼내면 지운다).
 * 로그인 상태가 아니면(로그인을 취소했다) 버리고 null. 형식이 틀렸거나 10분이 지난 표지도 null.
 */
export const takePendingPlanShareToken = (
  storage: PlanSharePendingStorage | null,
  isSignedIn: boolean,
  now = Date.now(),
): string | null => {
  const token = takePlanSharePending(storage, now);

  return isSignedIn ? token : null;
};

/** 주소의 공유 링크를 읽는 데 필요한 것 (웹: window.location·history.replaceState·sessionStorage) */
export interface PlanShareLaunchDependencies {
  getCurrentUrl: () => string;
  /** 기록을 새로 쌓지 않고 주소만 바꾼다 (history.replaceState) */
  replaceUrl: (url: string) => void;
  storage: PlanSharePendingStorage | null;
  isSignedIn: boolean;
  /** 지금 시각 (ms, 표지 유효 시간 판정). 없으면 Date.now() */
  now?: number;
}

/** 주소·표지에서 찾은 공유 링크 */
export interface PlanShareLaunch {
  /** 열기를 시도할지 */
  shouldOpen: boolean;
  /** 형식이 맞는 토큰 (형식이 틀렸으면 null — 열기에서 실패 안내) */
  token: string | null;
}

const NO_LAUNCH: PlanShareLaunch = { shouldOpen: false, token: null };

/**
 * 주소 프래그먼트의 `#share=<토큰>`을 읽고 곧바로 주소에서 지운다(새로 고침·주소 복사로 토큰이 다시 퍼지지 않게 — 상태는 스토어에 둔다).
 * 프래그먼트에 없으면 로그인을 거쳐 돌아온 탭의 표지(takePendingPlanShareToken)를 본다. 여러 번 불러도 안전하다.
 */
export const capturePlanShareLaunch = ({
  getCurrentUrl,
  replaceUrl,
  storage,
  isSignedIn,
  now = Date.now(),
}: PlanShareLaunchDependencies): PlanShareLaunch => {
  let currentUrl: string;

  try {
    currentUrl = getCurrentUrl();
  } catch {
    return NO_LAUNCH;
  }

  let hash: string;

  try {
    hash = new URL(currentUrl).hash;
  } catch {
    return NO_LAUNCH;
  }

  const parsed = parsePlanShareHash(hash);

  if (parsed.hasShare) {
    replaceUrl(stripPlanShareHash(currentUrl));

    return { shouldOpen: true, token: parsed.token };
  }

  const pending = takePendingPlanShareToken(storage, isSignedIn, now);

  return pending === null ? NO_LAUNCH : { shouldOpen: true, token: pending };
};

/** 주소에서 링크를 열 때 필요한 것 (웹: window.confirm) */
export interface PlanShareLocationDependencies extends PlanShareLaunchDependencies {
  /** 첫 로드면 true (확인 없이 연다), 앱을 쓰는 중 hashchange면 false */
  isInitial: boolean;
  /** 확인 대화상자. 열기로 했으면 true */
  confirmReplace: (message: string) => boolean;
}

/** 지금 작성 중인 경로가 있는지 (경유점이 하나라도 있으면) */
const hasDraftRoute = (): boolean => useRouteStore.getState().waypoints.length > 0;

/**
 * 주소의 공유 링크를 읽어(주소에서는 곧바로 지운다) 연다. 첫 로드는 바로 열고,
 * 앱을 쓰는 중 주소가 바뀐 것(hashchange)이면 작성 중인 경로가 있을 때 먼저 묻는다(취소하면 열지 않는다).
 */
export const openPlanShareFromLocation = async ({
  isInitial,
  confirmReplace,
  ...launchDependencies
}: PlanShareLocationDependencies): Promise<void> => {
  const launch = capturePlanShareLaunch(launchDependencies);

  if (!launch.shouldOpen) {
    return;
  }

  if (!isInitial && hasDraftRoute() && !confirmReplace(PLAN_SHARE_REPLACE_CONFIRM_MESSAGE)) {
    return;
  }

  await openPlanShareLink(launch.token);
};

// ---------------------------------------------------------------------------
// 링크 만들기 (주인)
// ---------------------------------------------------------------------------

/** 저장소를 읽고 대상이 그대로인지 확인하는 공통 처리: 창이 닫혔거나 대상·세션이 바뀌었으면 false */
const isSameDialog = (session: CloudSession, planId: string): boolean =>
  isActiveCloudSession(session) && usePlanShareStore.getState().dialogTarget?.planId === planId;

/** 창에 보일 공유 상태를 서버에서 읽는다 */
export const loadPlanShareStatus = async (): Promise<void> => {
  const target = usePlanShareStore.getState().dialogTarget;
  const session = getActiveCloudSession();

  if (!target || !session) {
    return;
  }

  usePlanShareStore.getState().setDialogStatus(null, LoadState.LOADING);

  const repository = await readRepository();

  if (!repository) {
    usePlanShareStore.getState().setDialogStatus(null, LoadState.ERROR);

    return;
  }

  try {
    const status = await repository.getStatus(target.planId);

    if (isSameDialog(session, target.planId)) {
      usePlanShareStore.getState().setDialogStatus(status, LoadState.READY);
    }
  } catch (error) {
    if (!isSameDialog(session, target.planId)) {
      return;
    }

    usePlanShareStore.getState().setDialogStatus(null, LoadState.ERROR);
    showShareFailure(error, PLAN_SHARE_STATUS_FAILED_MESSAGE);
  }
};

/**
 * 내 저장된 계획의 공유 링크 창을 연다. 비로그인이면 로그인 창(맥락 안내), 내 저장 계획이 아니면(planId null 포함) 저장 안내.
 * Plus 잠금은 창 안에서 보인다(켜기만 막고 끄기는 된다).
 */
export const openPlanShareDialog = async (planId: string | null, planName: string): Promise<void> => {
  const availability = resolvePlanShareAvailability({
    isSignedIn: getActiveCloudSession() !== null,
    planId,
    savedPlanIds: usePlanStore.getState().plans.map((plan) => plan.id),
  });

  if (availability === PlanShareAvailability.SIGNED_OUT) {
    useAccountStore.getState().openLoginDialog(PLAN_SHARE_CREATE_LOGIN_REASON);

    return;
  }

  if (availability === PlanShareAvailability.UNSAVED || planId === null) {
    showToast(PLAN_SHARE_UNSAVED_MESSAGE, ToastLevel.WARNING);

    return;
  }

  usePlanShareStore.getState().openDialog({ planId, planName });
  await loadPlanShareStatus();
};

/** 지금 지도에 연 경로의 공유 링크 창 (경로 탭 "공유" 버튼) */
export const openCurrentPlanShareDialog = async (): Promise<void> => {
  const { planId, name } = useRouteStore.getState();
  const saved = usePlanStore.getState().plans.find((plan) => plan.id === planId);

  await openPlanShareDialog(planId, saved?.name ?? name);
};

export const closePlanShareDialog = (): void => {
  usePlanShareStore.getState().closeDialog();
};

/**
 * 새로 켜는 것이 있는지 — 서버(ridgeline_set_plan_share)와 같은 규칙: 수정 링크 새로 만들기, 또는 꺼져 있던 링크를 켬.
 * 켜기만 Plus 전용이다(끄기·켜져 있는 링크 유지는 구독이 끝나도 할 수 있다). 상태를 모르면(null) 원하는 링크는 모두 새로 켜기.
 */
export const isPlanShareEnabling = (current: PlanShareStatus | null, change: PlanShareChange): boolean =>
  change.shouldRotateEdit ||
  (change.isViewEnabled && !current?.viewToken) ||
  (change.isEditEnabled && !current?.editToken);

/**
 * 공유 링크를 켜기·끄기·수정 링크 새로 만들기. 켜기는 Plus 전용(잠겼으면 구독 화면을 열고 요청하지 않는다 — 서버도 강제한다).
 * 요청하는 동안 버튼을 잠근다. 바뀌었으면 true
 */
export const updatePlanShareLinks = async (change: PlanShareChange): Promise<boolean> => {
  const { dialogTarget: target, dialogStatus, isDialogUpdating } = usePlanShareStore.getState();
  const session = getActiveCloudSession();

  if (!target || !session || isDialogUpdating) {
    return false;
  }

  if (isPlanShareEnabling(dialogStatus, change) && !ensureFeatureAvailable(PaidFeature.PLAN_SHARE)) {
    return false;
  }

  const repository = await readRepository();

  if (!repository) {
    showToast(PLAN_SHARE_UPDATE_FAILED_MESSAGE, ToastLevel.DANGER);

    return false;
  }

  usePlanShareStore.getState().setDialogUpdating(true);

  try {
    const status = await repository.setStatus(target.planId, change);

    if (!isSameDialog(session, target.planId)) {
      return false;
    }

    usePlanShareStore.getState().setDialogStatus(status, LoadState.READY);

    return true;
  } catch (error) {
    if (isSameDialog(session, target.planId)) {
      showShareFailure(error, PLAN_SHARE_UPDATE_FAILED_MESSAGE);
    }

    return false;
  } finally {
    if (isSameDialog(session, target.planId)) {
      usePlanShareStore.getState().setDialogUpdating(false);
    }
  }
};

/** 보기 링크 켜기·끄기 (수정 링크는 그대로) */
export const setPlanShareViewEnabled = async (isEnabled: boolean): Promise<boolean> => {
  const status = usePlanShareStore.getState().dialogStatus;

  return updatePlanShareLinks({
    isViewEnabled: isEnabled,
    isEditEnabled: status?.editToken != null,
    shouldRotateEdit: false,
  });
};

/** 수정 링크 켜기·끄기 (보기 링크는 그대로 — 끄면 편집자가 모두 해제된다) */
export const setPlanShareEditEnabled = async (isEnabled: boolean): Promise<boolean> => {
  const status = usePlanShareStore.getState().dialogStatus;

  return updatePlanShareLinks({
    isViewEnabled: status?.viewToken != null,
    isEditEnabled: isEnabled,
    shouldRotateEdit: false,
  });
};

/** 수정 링크 새로 만들기 (확인은 화면이 한다 — 기존 편집자 모두 해제) */
export const rotatePlanShareEditLink = async (): Promise<boolean> => {
  const status = usePlanShareStore.getState().dialogStatus;

  return updatePlanShareLinks({
    isViewEnabled: status?.viewToken != null,
    isEditEnabled: true,
    shouldRotateEdit: true,
  });
};

/** 클립보드 복사 포트 (브라우저·Electron: navigator.clipboard.writeText) */
export type ClipboardWriter = (text: string) => Promise<void>;

/** 링크를 복사하고 결과를 안내한다. 복사했으면 true */
export const copyPlanShareLink = async (url: string, writeText: ClipboardWriter | null): Promise<boolean> => {
  if (!writeText) {
    showToast(PLAN_SHARE_COPY_FAILED_MESSAGE, ToastLevel.WARNING);

    return false;
  }

  try {
    await writeText(url);
    showToast(PLAN_SHARE_COPIED_MESSAGE, ToastLevel.SUCCESS);

    return true;
  } catch {
    showToast(PLAN_SHARE_COPY_FAILED_MESSAGE, ToastLevel.WARNING);

    return false;
  }
};

// ---------------------------------------------------------------------------
// 공유받은 목록 (편집자)
// ---------------------------------------------------------------------------

/** 가장 최근 목록 요청 번호 (늦게 끝난 앞 요청의 결과는 버린다) */
let receivedRequest = 0;

/** 내가 편집자인 공유 목록 (로그인 때만 — 비로그인이면 비운다) */
export const refreshSharedPlans = async (): Promise<void> => {
  const session = getActiveCloudSession();

  receivedRequest += 1;

  const request = receivedRequest;

  if (!session) {
    usePlanShareStore.getState().setReceived([], LoadState.IDLE);

    return;
  }

  const isLatest = (): boolean => isActiveCloudSession(session) && request === receivedRequest;
  const repository = await readRepository();

  if (!repository) {
    if (isLatest()) {
      usePlanShareStore.getState().setReceivedState(LoadState.ERROR);
    }

    return;
  }

  usePlanShareStore.getState().setReceivedState(LoadState.LOADING);

  try {
    const received = await repository.listShared();

    if (isLatest()) {
      usePlanShareStore.getState().setReceived(received, LoadState.READY);
    }
  } catch (error) {
    if (!isLatest()) {
      return;
    }

    usePlanShareStore.getState().setReceivedState(LoadState.ERROR);

    const message = describeShareFailure(error, PLAN_SHARE_LIST_FAILED_MESSAGE);

    if (message) {
      showToast(message, ToastLevel.DANGER);
    }
  }
};

/** 공유받은 계획을 그 수정 링크로 연다 (서버의 최신 내용·권한으로) */
export const openSharedPlanEntry = async (entry: SharedPlanEntry): Promise<void> => {
  await openPlanShareLink(entry.editToken);
};

/** 편집자에서 나간다. 지금 연 계획이 그 공유면 읽기 전용으로 바꾼다(저장은 내 계획으로 복사) */
export const leaveSharedPlan = async (token: string): Promise<void> => {
  const session = getActiveCloudSession();
  const repository = session ? await readRepository() : null;

  if (!session || !repository) {
    showToast(PLAN_SHARE_LEAVE_FAILED_MESSAGE, ToastLevel.DANGER);

    return;
  }

  try {
    await repository.leave(token);

    if (!isActiveCloudSession(session)) {
      return;
    }

    usePlanShareStore.getState().removeReceived(token);
    usePlanShareStore.getState().updateCurrent(token, { role: PlanShareRole.VIEW, canJoin: false });
    showToast('공유 계획에서 나갔습니다.', ToastLevel.SUCCESS);
  } catch (error) {
    if (isActiveCloudSession(session)) {
      showShareFailure(error, PLAN_SHARE_LEAVE_FAILED_MESSAGE);
    }
  }
};

// ---------------------------------------------------------------------------
// 손상된 계획 (주인)
// ---------------------------------------------------------------------------

/**
 * 손상된 계획(내용을 읽을 수 없는 서버 계획)의 공유를 끈다 — 두 링크를 모두 끄고 편집자를 해제한다.
 * 끄기는 Plus가 아니어도 된다. 껐으면 true
 */
export const turnOffCorruptedPlanShare = async (planId: string): Promise<boolean> => {
  const session = getActiveCloudSession();
  const repository = session ? await readRepository() : null;

  if (!session || !repository) {
    showToast(PLAN_SHARE_SHARE_OFF_FAILED_MESSAGE, ToastLevel.DANGER);

    return false;
  }

  try {
    await repository.setStatus(planId, {
      isViewEnabled: false,
      isEditEnabled: false,
      shouldRotateEdit: false,
    });

    if (!isActiveCloudSession(session)) {
      return false;
    }

    showToast('공유를 껐습니다.', ToastLevel.SUCCESS);
    await refreshPlans();

    return true;
  } catch (error) {
    if (isActiveCloudSession(session)) {
      showShareFailure(error, PLAN_SHARE_SHARE_OFF_FAILED_MESSAGE);
    }

    return false;
  }
};
