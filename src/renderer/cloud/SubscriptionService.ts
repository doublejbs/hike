import { BillingCallbackKind } from '@shared/billing/BillingCallbackKind';
import { resolveCallbackErrorCode } from '@shared/billing/BillingCallback';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { toBillingErrorCode } from '@shared/billing/BillingRequestError';
import { canStartSubscription, canUseFeature } from '@shared/billing/Entitlement';
import type { PaidFeature } from '@shared/billing/PaidFeature';
import type { PlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { HikeApi } from '@shared/ipc/HikeApi';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { LoadState } from '@renderer/model/LoadState';
import { SubscriptionAction } from '@renderer/model/SubscriptionAction';
import { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';
import { useAccountStore } from '@renderer/state/AccountStore';
import { selectCurrentEntitlement, selectEntitlement, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import type { BillingGateway } from './BillingGateway';
import type { PendingBillingCallback } from './BillingReturn';
import { takePendingBillingCallback, takeSubscribeIntent } from './BillingReturn';
import { reportCloudError } from './CloudErrorReporter';
import { CloudRequestError } from './CloudRequestError';
import type { CloudSession } from './CloudSession';
import { getActiveCloudSession, isActiveCloudSession } from './CloudSession';
import { PLUS_LOGIN_REASON } from './LoginReason';
import { onUserDataReset } from './UserDataReset';

/** 창 포커스로 다시 읽는 최소 간격 (데스크탑: 브라우저에서 결제하고 돌아올 때, ms) */
export const SUBSCRIPTION_FOCUS_REFRESH_INTERVAL_MS = 30_000;

/**
 * ACTIVE 구독은 기간 끝 + 이 시간에 한 번 다시 읽는다 (ms). 서버가 기간 끝에 갱신하면 새 행을 일찍 반영하고,
 * 여전히 낡았으면 유예 끝에 한 번 더 읽는다 — 반복 요청은 하지 않는다.
 */
export const SUBSCRIPTION_PERIOD_END_REFRESH_DELAY_MS = 5 * 60 * 1000;

/** setTimeout이 받는 최대 지연 (약 24.8일 — 넘으면 나눠서 다시 맞춘다) */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

/** 구독 시작에 쓰는 플랫폼 기능 (window.hike) */
export type BillingPlatform = Pick<HikeApi, 'getBillingCheckout' | 'requestBillingAuth' | 'openExternal'>;
/** 외부 링크(웹 구독 화면·약관)를 여는 플랫폼 기능 */
type LinkPlatform = Pick<HikeApi, 'openExternal'>;

/** 진행 중인 읽기 (같은 세션이면 겹쳐 부르지 않고 기다린다) */
let loading: { session: CloudSession; promise: Promise<void> } | null = null;
/** 마지막으로 읽기를 시작한 시각 (포커스 새로 고침 간격) */
let lastLoadStartedMs: number | null = null;
/** 기간 끝 직후·혜택 끝에 구독을 다시 읽는 타이머 (하나만 둔다) */
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

const getStore = () => useSubscriptionStore.getState();

const clearRefreshTimer = (): void => {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
};

/** 다음에 다시 읽을 시각과, 그 시각이 혜택 끝인지 */
interface RefreshPoint {
  atMs: number;
  isAccessEnd: boolean;
}

/**
 * 다음 다시 읽기 시점. 혜택이 없으면 null.
 * ACTIVE는 기간 끝 + SUBSCRIPTION_PERIOD_END_REFRESH_DELAY_MS가 아직 오지 않았으면 그때(갱신된 행을 일찍 반영), 그 밖은 혜택 끝.
 */
const resolveRefreshPoint = (nowMs: number): RefreshPoint | null => {
  const state = getStore();
  const { accessUntilMs } = selectEntitlement(state);

  if (accessUntilMs === null) {
    return null;
  }

  if (state.subscription?.status === SubscriptionStatus.ACTIVE) {
    const earlyMs = Date.parse(state.subscription.currentPeriodEnd) + SUBSCRIPTION_PERIOD_END_REFRESH_DELAY_MS;

    if (nowMs < earlyMs && earlyMs < accessUntilMs) {
      return { atMs: earlyMs, isAccessEnd: false };
    }
  }

  return { atMs: accessUntilMs, isAccessEnd: true };
};

/**
 * 읽은 구독 행 기준으로 다음 다시 읽기를 예약한다 (이전 타이머는 지운다).
 * 혜택 끝이면 먼저 판정 시각(clockMs)을 지금으로 맞춰 잠근 뒤 다시 읽는다 — 서버가 갱신했으면 읽기 결과로 다시 풀리고,
 * 읽지 못하면 잠긴 채 둔다. 다시 읽기에 성공하면 runLoad가 다음 시점을 예약한다.
 * 지연이 setTimeout 한도를 넘으면 한도만큼 기다린 뒤 다시 예약한다.
 */
const scheduleSubscriptionRefresh = (): void => {
  clearRefreshTimer();

  const point = resolveRefreshPoint(Date.now());

  if (point === null) {
    return;
  }

  const delay = Math.min(Math.max(point.atMs - Date.now(), 0) + 1, MAX_TIMER_DELAY_MS);

  refreshTimer = setTimeout(() => {
    refreshTimer = null;

    const nowMs = Date.now();

    if (nowMs <= point.atMs) {
      scheduleSubscriptionRefresh();

      return;
    }

    if (point.isAccessEnd) {
      getStore().setClock(nowMs);
    }

    void loadSubscription();
  }, delay);
};

onUserDataReset(() => {
  loading = null;
  lastLoadStartedMs = null;
  clearRefreshTimer();
});

/**
 * 구독 행과 베타 개방 설정(F14-B)을 함께 읽는다. 베타 설정 읽기는 실패해도 false(닫힘)라 구독 읽기의 성공·실패가
 * 결과를 정한다. 단 베타 설정 읽기의 인증 만료는 reject 되어 구독 읽기 실패와 같이 보고(로그아웃)된다.
 */
const runLoad = async (session: CloudSession): Promise<void> => {
  getStore().beginLoading();

  try {
    const [subscription, isBetaOpen] = await Promise.all([
      session.subscriptions.load(),
      session.betaAccess.loadIsBetaOpen(),
    ]);

    if (isActiveCloudSession(session)) {
      getStore().setLoaded(subscription, Date.now(), isBetaOpen);
      scheduleSubscriptionRefresh();
    }
  } catch (error) {
    if (!isActiveCloudSession(session)) {
      return;
    }

    // 인증 만료면 로그아웃(비로그인 상태 + 로그인 창)으로 보낸다. 그 밖은 무료로 보고 다시 시도를 보여 준다
    reportCloudError(error);
    getStore().setLoadFailed();
    clearRefreshTimer();
  }
};

/**
 * 현재 계정의 구독 상태를 읽는다. 읽는 중이면 그 읽기를 기다린다. 계정이 바뀐 뒤 도착한 결과는 버린다.
 * 실패하면 무료(잠금)로 보고 loadState를 ERROR로 둔다 — 화면이 다시 시도 버튼을 보인다.
 */
export const loadSubscription = async (): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session) {
    return;
  }

  if (loading?.session === session) {
    await loading.promise;

    return;
  }

  lastLoadStartedMs = Date.now();

  const promise = runLoad(session);

  loading = { session, promise };

  try {
    await promise;
  } finally {
    if (loading?.promise === promise) {
      loading = null;
    }
  }
};

/** 아직 읽지 않았거나 읽는 중이면 읽기가 끝날 때까지 기다린다 (이미 READY·ERROR면 바로 돌아온다) */
export const ensureSubscriptionLoaded = async (): Promise<void> => {
  const { loadState } = getStore();

  if (loadState === LoadState.READY || loadState === LoadState.ERROR) {
    return;
  }

  await loadSubscription();
};

/** 창이 다시 포커스를 받았을 때 (데스크탑). 직전 읽기에서 최소 간격이 지나지 않았으면 부르지 않는다 */
export const refreshSubscriptionOnFocus = async (nowMs: number = Date.now()): Promise<void> => {
  if (lastLoadStartedMs !== null && nowMs - lastLoadStartedMs < SUBSCRIPTION_FOCUS_REFRESH_INTERVAL_MS) {
    return;
  }

  await loadSubscription();
};

/** 작업 실패 처리: 인증 만료는 로그아웃, 사용자 취소는 조용히, 그 밖은 코드로 안내 */
const showActionError = (session: CloudSession, error: unknown): void => {
  if (!isActiveCloudSession(session)) {
    return;
  }

  const code = toBillingErrorCode(error);

  if (code === BillingErrorCode.UNAUTHORIZED) {
    reportCloudError(new CloudRequestError(CloudErrorKind.AUTH_EXPIRED));

    return;
  }

  getStore().setError(code === BillingErrorCode.USER_CANCELED ? null : code);
};

const finishAction = (session: CloudSession): void => {
  if (isActiveCloudSession(session)) {
    getStore().finishAction();
  }
};

/**
 * 작업을 시작하고 결제 Edge Function을 돌려준다. 다른 작업이 진행 중이면 그 작업의 상태·오류를 건드리지 않고 null.
 * 결제 함수가 연결되지 않았으면(데스크탑 — 읽기 전용) NOT_CONFIGURED를 보이고 작업을 끝낸 뒤 null.
 */
const beginBillingAction = (session: CloudSession, action: SubscriptionAction): BillingGateway | null => {
  if (!getStore().beginAction(action)) {
    return null;
  }

  if (!session.billing) {
    getStore().setError(BillingErrorCode.NOT_CONFIGURED);
    getStore().finishAction();
  }

  return session.billing;
};

/**
 * 데스크탑: 웹 구독 화면(`?subscribe=1`)을 시스템 브라우저로 연다. 구독·해지·재개는 웹에서 한다 — Edge Function은 부르지 않는다.
 * 공개 주소가 없으면 NOT_CONFIGURED, 열지 못하면 링크 오류를 보인다.
 */
export const openWebSubscriptionPage = async (
  platform: Pick<HikeApi, 'getBillingCheckout' | 'openExternal'>,
): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session) {
    return;
  }

  // 다른 작업이 진행 중이면 그 작업의 상태·오류를 건드리지 않는다 (시작하면 지난 안내·오류는 지운다)
  if (!getStore().beginAction(SubscriptionAction.OPEN_WEB)) {
    return;
  }

  const url = platform.getBillingCheckout().subscribePageUrl;

  if (url === null) {
    getStore().setError(BillingErrorCode.NOT_CONFIGURED);
    getStore().finishAction();

    return;
  }

  try {
    await platform.openExternal(url);

    if (isActiveCloudSession(session)) {
      getStore().setNotice(SubscriptionNotice.EXTERNAL_OPENED);
    }
  } catch {
    if (isActiveCloudSession(session)) {
      getStore().setLinkError(true);
    }
  } finally {
    finishAction(session);
  }
};

/** 약관·처리방침 등 외부 링크. 주소가 없으면 아무것도 하지 않고, 열지 못하면 링크 오류를 보인다 */
export const openSubscriptionLink = async (url: string | null, platform: LinkPlatform): Promise<void> => {
  if (url === null) {
    return;
  }

  getStore().setLinkError(false);

  try {
    await platform.openExternal(url);
  } catch {
    getStore().setLinkError(true);
  }
};

/** 웹: billing-prepare로 customerKey를 받아 결제창을 연다 (성공·실패 시 페이지가 이동한다) */
const requestInAppBillingAuth = async (
  session: CloudSession,
  platform: BillingPlatform,
  interval: PlanInterval,
  customerPhone: string | null,
) => {
  const billing = beginBillingAction(session, SubscriptionAction.SUBSCRIBE);

  if (!billing) {
    return;
  }

  const user = useAccountStore.getState().user;

  try {
    const { customerKey } = await billing.prepare(interval);

    if (!isActiveCloudSession(session)) {
      return;
    }

    await platform.requestBillingAuth({
      customerKey,
      interval,
      customerEmail: user?.email ?? null,
      customerName: user?.displayName ?? null,
      customerPhone,
    });
  } catch (error) {
    showActionError(session, error);
  } finally {
    finishAction(session);
  }
};

/** 읽어 둔 구독 행 기준으로 새 구독이 막혀 있는지 (읽지 못했으면 서버 판정에 맡긴다) */
const isSubscriptionBlocked = (): boolean => {
  const { loadState, subscription } = getStore();

  return loadState === LoadState.READY && !canStartSubscription(subscription, Date.now());
};

/**
 * "구독하기". 웹은 결제창을 연다. 데스크탑(외부 사이트 방식)은 결제 함수를 부르지 않고 웹 구독 화면을 브라우저로 연다.
 * 결제를 시작할 수 없는 설정(클라이언트 키 없음 등)이면 NOT_CONFIGURED, 이미 구독 중인 행이면 ALREADY_SUBSCRIBED 안내만 한다.
 * customerPhone: 결제창에 넘길 휴대폰 번호(숫자만). 저장하지 않는다.
 */
export const startSubscription = async (
  interval: PlanInterval,
  platform: BillingPlatform,
  customerPhone: string | null = null,
): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session || getStore().pendingAction !== null) {
    return;
  }

  const checkout = platform.getBillingCheckout();

  if (checkout.mode === BillingCheckoutMode.EXTERNAL_SITE) {
    await openWebSubscriptionPage(platform);

    return;
  }

  if (!checkout.isReady) {
    getStore().setError(BillingErrorCode.NOT_CONFIGURED);

    return;
  }

  if (isSubscriptionBlocked()) {
    getStore().setError(BillingErrorCode.ALREADY_SUBSCRIBED);

    return;
  }

  await requestInAppBillingAuth(session, platform, interval, customerPhone);
};

/** 해지·재개 공통: 성공하면 안내하고 상태를 다시 읽는다 */
const runChange = async (
  action: SubscriptionAction,
  request: (billing: BillingGateway) => Promise<void>,
  notice: SubscriptionNotice,
): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session) {
    return;
  }

  const billing = beginBillingAction(session, action);

  if (!billing) {
    return;
  }

  try {
    await request(billing);

    if (isActiveCloudSession(session)) {
      getStore().setNotice(notice);
    }
  } catch (error) {
    showActionError(session, error);
  } finally {
    finishAction(session);
  }

  if (isActiveCloudSession(session)) {
    await loadSubscription();
  }
};

/** 해지. ACTIVE는 해지 예약(기간 끝까지 사용), PAST_DUE는 서버가 바로 끝낸다(EXPIRED) — 안내를 따로 둔다 */
export const cancelSubscription = async (): Promise<void> => {
  const isPastDue = getStore().subscription?.status === SubscriptionStatus.PAST_DUE;

  await runChange(
    SubscriptionAction.CANCEL,
    (billing) => billing.cancel(),
    isPastDue ? SubscriptionNotice.ENDED : SubscriptionNotice.CANCELED,
  );
};

/** 해지 취소 (기간이 남은 CANCELED → ACTIVE) */
export const resumeSubscription = async (): Promise<void> => {
  await runChange(SubscriptionAction.RESUME, (billing) => billing.resume(), SubscriptionNotice.RESUMED);
};

/**
 * 결제창 성공: billing-confirm 후 상태를 다시 읽는다. 실패해도 다시 읽는다(서버가 이미 처리했을 수 있다).
 * 확정하는 동안 대화상자는 닫을 수 없다(SubscriptionDialogRule).
 */
const confirmBilling = async (
  session: CloudSession,
  callback: Extract<PendingBillingCallback, { kind: BillingCallbackKind.SUCCESS }>,
): Promise<void> => {
  getStore().openDialog();

  const billing = beginBillingAction(session, SubscriptionAction.CONFIRM);

  if (billing) {
    try {
      await billing.confirm({
        billingKey: callback.billingKey,
        customerKey: callback.customerKey,
        interval: callback.interval,
      });

      if (isActiveCloudSession(session)) {
        trackEvent(AnalyticsEvent.SUBSCRIBE_DONE, { interval: callback.interval });
        getStore().setNotice(SubscriptionNotice.CONFIRMED);
      }
    } catch (error) {
      showActionError(session, error);
    } finally {
      finishAction(session);
    }
  }

  if (isActiveCloudSession(session)) {
    await loadSubscription();
  }
};

/** 결제창에서 돌아온 결과를 처리한다. 사용자 취소는 안내 없이 넘어간다 */
const processBillingCallback = async (session: CloudSession, callback: PendingBillingCallback): Promise<void> => {
  if (callback.kind === BillingCallbackKind.SUCCESS) {
    await confirmBilling(session, callback);

    return;
  }

  const code = resolveCallbackErrorCode(callback.code);

  if (code !== BillingErrorCode.USER_CANCELED) {
    getStore().openDialog();
    getStore().setError(code);
  }

  await loadSubscription();
};

/**
 * 로그인 세션을 연 직후(AccountController): 결제창에서 돌아온 결과가 있으면 확정(또는 실패 안내) 후 상태를 읽고,
 * 없으면 상태만 읽는다. `?subscribe=1`로 들어왔으면 구독 화면을 연다.
 * 결제 결과는 한 번만 꺼내므로 같은 빌링키로 billing-confirm을 두 번 보내지 않는다.
 */
export const startSubscriptionSession = async (): Promise<void> => {
  const session = getActiveCloudSession();

  if (!session) {
    return;
  }

  if (takeSubscribeIntent()) {
    getStore().openDialog();
  }

  const callback = takePendingBillingCallback();

  if (callback) {
    await processBillingCallback(session, callback);

    return;
  }

  await loadSubscription();
};

/**
 * 구독 화면을 연다 (잠긴 기능·계정 메뉴·계획 한도). 지난 안내·오류는 지우고, notice가 있으면 그 맥락 안내와 함께.
 * 비로그인이면 구독 화면 대신 Plus 안내와 함께 로그인 창을 연다 (F12-A)
 */
export const openSubscriptionDialog = (notice: SubscriptionNotice | null = null): void => {
  if (!getActiveCloudSession()) {
    useAccountStore.getState().openLoginDialog(PLUS_LOGIN_REASON);

    return;
  }

  trackEvent(AnalyticsEvent.SUBSCRIPTION_DIALOG_OPEN);
  getStore().openDialog(notice);
};

export const closeSubscriptionDialog = (): void => {
  getStore().closeDialog();
};

/** 무료 계획 한도에 닿았을 때: 구독 화면에 한도 안내와 함께 연다 (오버레이 뒤에 깔리는 토스트는 띄우지 않는다) */
export const showFreePlanLimit = (): void => {
  openSubscriptionDialog(SubscriptionNotice.PLAN_LIMIT);
};

/** 지금 이 기능을 쓸 수 있는지 (미로드·실패는 무료) */
export const isFeatureAvailable = (feature: PaidFeature, nowMs: number = Date.now()): boolean =>
  canUseFeature(selectCurrentEntitlement(getStore(), nowMs), feature);

/** 기능을 시작하기 직전의 검사. 쓸 수 없으면 구독 화면(비로그인이면 로그인 창)을 열고 false */
export const ensureFeatureAvailable = (feature: PaidFeature): boolean => {
  if (isFeatureAvailable(feature)) {
    return true;
  }

  trackEvent(AnalyticsEvent.PAID_FEATURE_BLOCKED, { feature });
  openSubscriptionDialog();

  return false;
};
