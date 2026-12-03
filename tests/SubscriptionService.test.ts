import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError } from '@shared/billing/BillingRequestError';
import { ACTIVE_RENEWAL_GRACE_MS } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { captureBillingReturn, takePendingBillingCallback, takeSubscribeIntent } from '@renderer/cloud/BillingReturn';
import { registerAuthExpiredHandler } from '@renderer/cloud/CloudErrorReporter';
import { createCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { CloudTable } from '@renderer/cloud/CloudTable';
import {
  SUBSCRIPTION_FOCUS_REFRESH_INTERVAL_MS,
  SUBSCRIPTION_PERIOD_END_REFRESH_DELAY_MS,
  cancelSubscription,
  ensureFeatureAvailable,
  ensureSubscriptionLoaded,
  isFeatureAvailable,
  loadSubscription,
  openSubscriptionDialog,
  openSubscriptionLink,
  openWebSubscriptionPage,
  refreshSubscriptionOnFocus,
  resumeSubscription,
  showFreePlanLimit,
  startSubscription,
  startSubscriptionSession,
} from '@renderer/cloud/SubscriptionService';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { SubscriptionAction } from '@renderer/model/SubscriptionAction';
import { SubscriptionNotice } from '@renderer/model/SubscriptionNotice';
import { useAccountStore } from '@renderer/state/AccountStore';
import { selectCanUseFeature, selectEntitlement, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { createFakeGateway, flushPromises } from './CloudFakes';
import {
  AUTH_KEY,
  CUSTOMER_KEY,
  PAST_END,
  createFakeBillingGateway,
  createFakePlatform,
  createSubscriptionRow,
} from './SubscriptionFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const SUCCESS_URL = `https://ridgeline.example/?billing=success&interval=YEAR&authKey=${AUTH_KEY}&customerKey=${CUSTOMER_KEY}`;

/** 모듈에 남은 결제 결과·subscribe 표지를 비운다 */
const drainBillingReturn = () => {
  takePendingBillingCallback();
  takeSubscribeIntent();
};

const readEntitlement = () => selectEntitlement(useSubscriptionStore.getState());

/** 결제창에서 돌아온 주소를 앱 시작 때처럼 읽어 둔다 */
const captureUrl = (url: string, storage: Map<string, string> | null = null) => {
  const replaceUrl = vi.fn();

  captureBillingReturn({
    getCurrentUrl: () => url,
    replaceUrl,
    intentStorage: storage
      ? {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => {
            storage.set(key, value);
          },
          removeItem: (key) => {
            storage.delete(key);
          },
        }
      : null,
  });

  return replaceUrl;
};

describe('SubscriptionService', () => {
  let fake: ReturnType<typeof createFakeGateway>;
  let billing: ReturnType<typeof createFakeBillingGateway>;

  const openSession = (userId = 'user-1') => {
    const session = createCloudSession(userId, fake.gateway, { billing: billing.gateway });

    setActiveCloudSession(session);

    return session;
  };

  beforeEach(() => {
    fake = createFakeGateway();
    billing = createFakeBillingGateway();
    drainBillingReturn();
    resetUserData();
    openSession();
    useAccountStore.setState({ user: { id: 'user-1', displayName: '김등산', email: 'a@example.com' } });
  });

  afterEach(() => {
    setActiveCloudSession(null);
    registerAuthExpiredHandler(null);
    drainBillingReturn();
    resetUserData();
    vi.useRealTimers();
  });

  describe('구독 상태 읽기', () => {
    it('행이 없으면 무료(READY)로 둔다', async () => {
      await loadSubscription();

      expect(useSubscriptionStore.getState()).toMatchObject({
        loadState: LoadState.READY,
        subscription: null,
      });
      expect(readEntitlement()).toMatchObject({ isSubscriber: false, planLimit: 3 });
      expect(fake.operationsOf(CloudTable.SUBSCRIPTIONS)).toEqual(['select']);
    });

    it('subscriptions에서 정해진 열만 읽는다 (빌링키·customerKey 없음)', async () => {
      await loadSubscription();

      expect(fake.calls[0]?.payload.columns).toEqual([
        'plan_interval',
        'status',
        'current_period_start',
        'current_period_end',
        'next_charge_at',
        'card_issuer_code',
        'card_number_masked',
      ]);
    });

    it('유효한 구독 행이면 구독자로 연다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);

      await loadSubscription();

      expect(readEntitlement()).toMatchObject({ isSubscriber: true, planLimit: 200 });
      expect(isFeatureAvailable(PaidFeature.FLYTHROUGH)).toBe(true);
    });

    it('형식이 깨진 행·기간이 지난 행은 무료로 본다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ status: 'WHATEVER' })]);
      await loadSubscription();
      expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.READY, subscription: null });

      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ current_period_end: PAST_END, current_period_start: '2000-01-01T00:00:00.000Z' })]);
      await loadSubscription();
      expect(readEntitlement().isSubscriber).toBe(false);
    });

    it('읽기에 실패하면 ERROR·무료(잠금)로 두고 다시 시도하면 회복한다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
      await loadSubscription();
      fake.failNext('select', CloudErrorKind.NETWORK);

      await loadSubscription();

      expect(useSubscriptionStore.getState()).toMatchObject({
        loadState: LoadState.ERROR,
        subscription: null,
      });
      expect(readEntitlement().isSubscriber).toBe(false);
      expect(isFeatureAvailable(PaidFeature.EXPORT)).toBe(false);

      await loadSubscription();

      expect(useSubscriptionStore.getState().loadState).toBe(LoadState.READY);
      expect(isFeatureAvailable(PaidFeature.EXPORT)).toBe(true);
    });

    it('이미 읽은 뒤 다시 읽는 동안에는 이전 값을 유지하고 새로 고침 중으로 표시한다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
      await loadSubscription();

      const hold = fake.holdNext('select');
      const pending = loadSubscription();

      expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.READY, isRefreshing: true });
      expect(readEntitlement().isSubscriber).toBe(true);

      hold.release();
      await pending;

      expect(useSubscriptionStore.getState().isRefreshing).toBe(false);
    });

    it('인증 만료면 로그아웃 처리를 부른다', async () => {
      const handler = vi.fn();

      registerAuthExpiredHandler(handler);
      fake.failNext('select', CloudErrorKind.AUTH_EXPIRED);

      await loadSubscription();

      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('겹쳐 부르면 한 번만 읽는다', async () => {
      await Promise.all([loadSubscription(), loadSubscription()]);

      expect(fake.operationsOf(CloudTable.SUBSCRIPTIONS)).toEqual(['select']);
    });

    it('읽는 사이 계정이 바뀌면 결과를 버린다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);

      const hold = fake.holdNext('select');
      const pending = loadSubscription();

      resetUserData();
      openSession('user-2');
      hold.release();
      await pending;

      expect(useSubscriptionStore.getState()).toMatchObject({ loadState: LoadState.IDLE, subscription: null });
    });

    it('로그아웃·계정 전환(resetUserData)이면 구독 상태와 구독 화면을 비운다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
      await loadSubscription();
      useSubscriptionStore.getState().openDialog(SubscriptionNotice.PLAN_LIMIT);

      resetUserData();

      expect(useSubscriptionStore.getState()).toMatchObject({
        loadState: LoadState.IDLE,
        subscription: null,
        isDialogOpen: false,
        notice: null,
      });
      expect(readEntitlement().isSubscriber).toBe(false);
    });

    it('미로드 상태는 무료(잠금)다', () => {
      expect(useSubscriptionStore.getState().loadState).toBe(LoadState.IDLE);
      expect(isFeatureAvailable(PaidFeature.WEATHER)).toBe(false);
    });

    it('기능 시작 검사는 지금 시각으로 다시 판정한다 (읽은 뒤 기간이 끝나면 잠금)', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ current_period_end: '2030-01-01T00:00:00.000Z' })]);
      await loadSubscription();

      expect(isFeatureAvailable(PaidFeature.FLYTHROUGH, Date.parse('2029-12-31T00:00:00.000Z'))).toBe(true);
      // ACTIVE는 기간 끝 + 3시간(갱신 여유)까지
      expect(isFeatureAvailable(PaidFeature.FLYTHROUGH, Date.parse('2030-01-01T02:59:59.999Z'))).toBe(true);
      expect(isFeatureAvailable(PaidFeature.FLYTHROUGH, Date.parse('2030-01-01T03:00:00.000Z'))).toBe(false);
    });

    it('ensureFeatureAvailable: 쓸 수 없으면 구독 화면을 열고 false', async () => {
      expect(ensureFeatureAvailable(PaidFeature.FLYTHROUGH)).toBe(false);
      expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);

      useSubscriptionStore.getState().closeDialog();
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
      await loadSubscription();

      expect(ensureFeatureAvailable(PaidFeature.FLYTHROUGH)).toBe(true);
      expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
    });
  });

  describe('창 포커스 새로 고침', () => {
    it('최소 간격 안에서는 다시 읽지 않는다', async () => {
      const now = Date.now();

      await loadSubscription();
      await refreshSubscriptionOnFocus(now + 1_000);

      expect(fake.operationsOf(CloudTable.SUBSCRIPTIONS)).toEqual(['select']);

      await refreshSubscriptionOnFocus(now + SUBSCRIPTION_FOCUS_REFRESH_INTERVAL_MS + 1_000);

      expect(fake.operationsOf(CloudTable.SUBSCRIPTIONS)).toEqual(['select', 'select']);
    });
  });

  describe('결제창에서 돌아온 뒤 (startSubscriptionSession)', () => {
    it('성공이면 billing-confirm을 한 번만 보내고 상태를 다시 읽어 결과를 보인다', async () => {
      captureUrl(SUCCESS_URL);
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ plan_interval: PlanInterval.YEAR })]);

      await startSubscriptionSession();
      // StrictMode 이중 실행·두 번째 세션 시작에서도 다시 보내지 않는다
      captureUrl('https://ridgeline.example/');
      await startSubscriptionSession();

      expect(billing.gateway.confirm).toHaveBeenCalledTimes(1);
      expect(billing.gateway.confirm).toHaveBeenCalledWith({
        authKey: AUTH_KEY,
        customerKey: CUSTOMER_KEY,
        interval: PlanInterval.YEAR,
      });
      expect(useSubscriptionStore.getState()).toMatchObject({
        isDialogOpen: true,
        notice: SubscriptionNotice.CONFIRMED,
        errorCode: null,
        pendingAction: null,
      });
      expect(readEntitlement().isSubscriber).toBe(true);
    });

    it('확정이 진행 중이면 CONFIRM 작업으로 표시한다', async () => {
      captureUrl(SUCCESS_URL);

      let release: () => void = () => undefined;

      billing.gateway.confirm.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );

      const pending = startSubscriptionSession();

      await flushPromises();
      expect(useSubscriptionStore.getState().pendingAction).toBe(SubscriptionAction.CONFIRM);

      release();
      await pending;
      expect(useSubscriptionStore.getState().pendingAction).toBeNull();
    });

    it('확정이 실패하면 사유를 안내하고 그래도 상태를 다시 읽는다. 스토어에 authKey가 남지 않는다', async () => {
      captureUrl(SUCCESS_URL);
      billing.failNext('confirm', BillingErrorCode.CARD_REJECTED);

      await startSubscriptionSession();

      const state = useSubscriptionStore.getState();

      expect(state).toMatchObject({ errorCode: BillingErrorCode.CARD_REJECTED, loadState: LoadState.READY });
      expect(JSON.stringify(state)).not.toContain(AUTH_KEY);
      expect(JSON.stringify(state)).not.toContain(CUSTOMER_KEY);
    });

    it('사용자 취소(PAY_PROCESS_CANCELED)는 안내 없이 넘어간다', async () => {
      captureUrl('https://ridgeline.example/?billing=fail&interval=MONTH&code=PAY_PROCESS_CANCELED&message=x');

      await startSubscriptionSession();

      expect(billing.gateway.confirm).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState()).toMatchObject({ isDialogOpen: false, errorCode: null });
      expect(useSubscriptionStore.getState().loadState).toBe(LoadState.READY);
    });

    it('그 밖의 실패는 구독 화면을 열고 결제 실패로 안내한다 (토스 원문은 쓰지 않는다)', async () => {
      captureUrl('https://ridgeline.example/?billing=fail&interval=MONTH&code=REJECT_CARD_COMPANY&message=hello');

      await startSubscriptionSession();

      expect(useSubscriptionStore.getState()).toMatchObject({
        isDialogOpen: true,
        errorCode: BillingErrorCode.PAYMENT_FAILED,
      });
    });

    it('성공 주소의 값이 잘못됐으면 확정하지 않고 INVALID_CALLBACK', async () => {
      captureUrl('https://ridgeline.example/?billing=success&interval=WEEK&authKey=a&customerKey=short');

      await startSubscriptionSession();

      expect(billing.gateway.confirm).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState().errorCode).toBe(BillingErrorCode.INVALID_CALLBACK);
    });

    it('`?subscribe=1`로 들어왔으면 로그인 뒤 구독 화면을 열고 한 번만 연다', async () => {
      const storage = new Map<string, string>();

      captureUrl('https://ridgeline.example/?subscribe=1', storage);
      await startSubscriptionSession();

      expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
      expect(storage.size).toBe(0);

      useSubscriptionStore.getState().closeDialog();
      await startSubscriptionSession();

      expect(useSubscriptionStore.getState().isDialogOpen).toBe(false);
    });

    it('로그인(페이지 이동)을 거쳐도 탭 저장소의 표지로 구독 화면을 연다', async () => {
      const storage = new Map<string, string>();

      storage.set('ridgeline.subscribe-intent.v1', '1');
      // 로그인 후 돌아온 새 페이지 (쿼리 없음) — 메모리 표지 없이 저장소 표지만 있다
      captureUrl('https://ridgeline.example/', storage);
      await startSubscriptionSession();

      expect(useSubscriptionStore.getState().isDialogOpen).toBe(true);
    });

    it('결제 게이트웨이가 없으면(데스크탑) 확정을 보내지 않고 NOT_CONFIGURED로 안내한다', async () => {
      setActiveCloudSession(createCloudSession('user-1', fake.gateway));
      captureUrl(SUCCESS_URL);

      await startSubscriptionSession();

      expect(billing.gateway.confirm).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState()).toMatchObject({
        errorCode: BillingErrorCode.NOT_CONFIGURED,
        pendingAction: null,
      });
    });
  });

  describe('구독 시작 (startSubscription)', () => {
    it('웹: billing-prepare로 customerKey를 받아 결제창을 연다 (주기·이메일·이름 전달)', async () => {
      const platform = createFakePlatform();

      await startSubscription(PlanInterval.YEAR, platform);

      expect(billing.gateway.prepare).toHaveBeenCalledWith(PlanInterval.YEAR);
      expect(platform.requestBillingAuth).toHaveBeenCalledWith({
        customerKey: CUSTOMER_KEY,
        interval: PlanInterval.YEAR,
        customerEmail: 'a@example.com',
        customerName: '김등산',
      });
      expect(JSON.stringify(useSubscriptionStore.getState())).not.toContain(CUSTOMER_KEY);
    });

    it('클라이언트 키가 준비되지 않았으면 결제를 시작하지 않는다', async () => {
      const platform = createFakePlatform({ isReady: false });

      await startSubscription(PlanInterval.MONTH, platform);

      expect(billing.gateway.prepare).not.toHaveBeenCalled();
      expect(platform.requestBillingAuth).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState().errorCode).toBe(BillingErrorCode.NOT_CONFIGURED);
    });

    it('준비 실패(네트워크)는 사유를 안내하고 작업을 끝낸다', async () => {
      const platform = createFakePlatform();

      billing.failNext('prepare', BillingErrorCode.NETWORK);
      await startSubscription(PlanInterval.MONTH, platform);

      expect(platform.requestBillingAuth).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState()).toMatchObject({
        errorCode: BillingErrorCode.NETWORK,
        pendingAction: null,
      });
    });

    it('결제창을 닫으면(USER_CANCELED) 조용히 끝낸다', async () => {
      const platform = createFakePlatform();

      platform.requestBillingAuth.mockRejectedValueOnce(new BillingRequestError(BillingErrorCode.USER_CANCELED));
      await startSubscription(PlanInterval.MONTH, platform);

      expect(useSubscriptionStore.getState()).toMatchObject({ errorCode: null, pendingAction: null });
    });

    it('UNAUTHORIZED는 로그아웃 처리로 보낸다', async () => {
      const handler = vi.fn();
      const platform = createFakePlatform();

      registerAuthExpiredHandler(handler);
      billing.failNext('prepare', BillingErrorCode.UNAUTHORIZED);
      await startSubscription(PlanInterval.MONTH, platform);

      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('진행 중이면 다시 시작하지 않는다', async () => {
      const platform = createFakePlatform();

      platform.requestBillingAuth.mockImplementation(() => new Promise<undefined>(() => undefined));

      void startSubscription(PlanInterval.MONTH, platform);
      await flushPromises();
      await startSubscription(PlanInterval.MONTH, platform);

      expect(billing.gateway.prepare).toHaveBeenCalledTimes(1);
      expect(useSubscriptionStore.getState().pendingAction).toBe(SubscriptionAction.SUBSCRIBE);
    });

    it('이미 구독 중인 행(ACTIVE·PAST_DUE·기간 남은 CANCELED)이면 준비를 보내지 않고 ALREADY_SUBSCRIBED', async () => {
      const platform = createFakePlatform();

      for (const row of [
        createSubscriptionRow(),
        createSubscriptionRow({ status: SubscriptionStatus.PAST_DUE, current_period_end: PAST_END, current_period_start: '2000-01-01T00:00:00.000Z' }),
        createSubscriptionRow({ status: SubscriptionStatus.CANCELED, next_charge_at: null }),
      ]) {
        fake.setRows(CloudTable.SUBSCRIPTIONS, [row]);
        await loadSubscription();
        await startSubscription(PlanInterval.MONTH, platform);

        expect(useSubscriptionStore.getState().errorCode).toBe(BillingErrorCode.ALREADY_SUBSCRIBED);
      }

      expect(billing.gateway.prepare).not.toHaveBeenCalled();
    });

    it('기간이 끝난 CANCELED·EXPIRED는 새로 구독할 수 있다', async () => {
      const platform = createFakePlatform();

      fake.setRows(CloudTable.SUBSCRIPTIONS, [
        createSubscriptionRow({ status: SubscriptionStatus.CANCELED, current_period_end: PAST_END, current_period_start: '2000-01-01T00:00:00.000Z' }),
      ]);
      await loadSubscription();
      await startSubscription(PlanInterval.MONTH, platform);

      expect(billing.gateway.prepare).toHaveBeenCalledTimes(1);
    });

    it('데스크탑: 결제창 대신 웹 구독 화면을 외부 브라우저로 연다 (결제 함수는 부르지 않는다)', async () => {
      const url = 'https://ridgeline.example.app/?subscribe=1';
      const platform = createFakePlatform({
        mode: BillingCheckoutMode.EXTERNAL_SITE,
        isReady: true,
        subscribePageUrl: url,
      });

      await startSubscription(PlanInterval.MONTH, platform);

      expect(billing.gateway.prepare).not.toHaveBeenCalled();
      expect(platform.requestBillingAuth).not.toHaveBeenCalled();
      expect(platform.openExternal).toHaveBeenCalledWith(url);
      expect(useSubscriptionStore.getState().notice).toBe(SubscriptionNotice.EXTERNAL_OPENED);
    });

    it('데스크탑에서 공개 주소가 없으면 아무것도 열지 않고 NOT_CONFIGURED', async () => {
      const platform = createFakePlatform({ mode: BillingCheckoutMode.EXTERNAL_SITE, isReady: false });

      await startSubscription(PlanInterval.MONTH, platform);
      await openWebSubscriptionPage(platform);

      expect(platform.openExternal).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState().errorCode).toBe(BillingErrorCode.NOT_CONFIGURED);
    });

    it('NOT_CONFIGURED로 끝날 때도 지난 안내를 지우고 작업을 끝낸다 (다른 작업이 진행 중이면 건드리지 않는다)', async () => {
      const platform = createFakePlatform({ mode: BillingCheckoutMode.EXTERNAL_SITE, isReady: false });

      useSubscriptionStore.getState().setNotice(SubscriptionNotice.EXTERNAL_OPENED);
      await openWebSubscriptionPage(platform);

      expect(useSubscriptionStore.getState()).toMatchObject({
        notice: null,
        errorCode: BillingErrorCode.NOT_CONFIGURED,
        pendingAction: null,
      });

      useSubscriptionStore.getState().setError(null);
      useSubscriptionStore.getState().beginAction(SubscriptionAction.CANCEL);
      await openWebSubscriptionPage(platform);

      expect(useSubscriptionStore.getState()).toMatchObject({
        errorCode: null,
        pendingAction: SubscriptionAction.CANCEL,
      });
    });

    it('웹 구독 화면을 열지 못하면 링크 오류를 보인다', async () => {
      const platform = createFakePlatform({
        mode: BillingCheckoutMode.EXTERNAL_SITE,
        isReady: true,
        subscribePageUrl: 'https://ridgeline.example.app/?subscribe=1',
      });

      platform.openExternal.mockRejectedValueOnce(new Error('blocked'));
      await openWebSubscriptionPage(platform);

      expect(useSubscriptionStore.getState()).toMatchObject({ hasLinkError: true, pendingAction: null, notice: null });
    });

    it('약관 링크: 주소가 없으면 무시, 열지 못하면 링크 오류', async () => {
      const platform = createFakePlatform();

      await openSubscriptionLink(null, platform);

      expect(platform.openExternal).not.toHaveBeenCalled();

      platform.openExternal.mockRejectedValueOnce(new Error('blocked'));
      await openSubscriptionLink('https://ridgeline.example/Terms.html', platform);

      expect(useSubscriptionStore.getState().hasLinkError).toBe(true);

      await openSubscriptionLink('https://ridgeline.example/Terms.html', platform);

      expect(useSubscriptionStore.getState().hasLinkError).toBe(false);
    });
  });

  describe('해지·재개', () => {
    it('해지하면 안내하고 상태를 다시 읽는다', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ status: SubscriptionStatus.CANCELED, next_charge_at: null })]);

      await cancelSubscription();

      expect(billing.gateway.cancel).toHaveBeenCalledTimes(1);
      expect(useSubscriptionStore.getState()).toMatchObject({
        notice: SubscriptionNotice.CANCELED,
        pendingAction: null,
        subscription: { status: SubscriptionStatus.CANCELED },
      });
    });

    it('재개가 실패하면 사유를 안내한다', async () => {
      billing.failNext('resume', BillingErrorCode.NOT_SUBSCRIBED);

      await resumeSubscription();

      expect(useSubscriptionStore.getState()).toMatchObject({
        errorCode: BillingErrorCode.NOT_SUBSCRIBED,
        notice: null,
      });
    });

    it('재개하면 RESUMED 안내', async () => {
      await resumeSubscription();

      expect(billing.gateway.resume).toHaveBeenCalledTimes(1);
      expect(useSubscriptionStore.getState().notice).toBe(SubscriptionNotice.RESUMED);
    });

    it('PAST_DUE 해지는 바로 끝났다는 안내(ENDED)', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ status: SubscriptionStatus.PAST_DUE })]);
      await loadSubscription();
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow({ status: SubscriptionStatus.EXPIRED, next_charge_at: null })]);

      await cancelSubscription();

      expect(useSubscriptionStore.getState()).toMatchObject({
        notice: SubscriptionNotice.ENDED,
        subscription: { status: SubscriptionStatus.EXPIRED },
      });
    });

    it('다른 작업이 진행 중이면 그 작업의 상태·오류를 덮지 않는다', async () => {
      let release: () => void = () => undefined;

      billing.gateway.cancel.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );

      const pending = cancelSubscription();

      await flushPromises();
      useSubscriptionStore.getState().setError(BillingErrorCode.NETWORK);
      await resumeSubscription();
      setActiveCloudSession(createCloudSession('user-1', fake.gateway, { billing: null }));
      await resumeSubscription();

      expect(billing.gateway.resume).not.toHaveBeenCalled();
      expect(useSubscriptionStore.getState()).toMatchObject({
        pendingAction: SubscriptionAction.CANCEL,
        errorCode: BillingErrorCode.NETWORK,
      });

      release();
      await pending;
    });
  });

  describe('데스크탑 — 읽기 전용 (결제 함수가 주입되지 않은 세션)', () => {
    it('해지·재개·구독은 결제 함수를 부르지 않고 NOT_CONFIGURED 또는 웹 열기만 한다', async () => {
      const session = createCloudSession('user-1', fake.gateway);
      const platform = createFakePlatform({
        mode: BillingCheckoutMode.EXTERNAL_SITE,
        isReady: true,
        subscribePageUrl: 'https://ridgeline.example.app/?subscribe=1',
      });

      setActiveCloudSession(session);
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);
      await loadSubscription();

      await cancelSubscription();
      expect(useSubscriptionStore.getState()).toMatchObject({ errorCode: BillingErrorCode.NOT_CONFIGURED, pendingAction: null });

      await resumeSubscription();
      await startSubscription(PlanInterval.MONTH, platform);

      expect(session.billing).toBeNull();
      expect(billing.gateway.cancel).not.toHaveBeenCalled();
      expect(billing.gateway.resume).not.toHaveBeenCalled();
      expect(billing.gateway.prepare).not.toHaveBeenCalled();
      expect(platform.requestBillingAuth).not.toHaveBeenCalled();
      expect(platform.openExternal).toHaveBeenCalledTimes(1);
      // 구독 상태 읽기는 그대로 한다
      expect(readEntitlement().isSubscriber).toBe(true);
    });
  });

  describe('대화상자·한도 안내', () => {
    it('다시 열면 지난 안내·오류를 지우고, 맥락 안내를 주면 그 안내만 보인다', () => {
      useSubscriptionStore.getState().setError(BillingErrorCode.NETWORK);
      useSubscriptionStore.getState().setNotice(SubscriptionNotice.RESUMED);
      useSubscriptionStore.getState().setLinkError(true);

      openSubscriptionDialog();

      expect(useSubscriptionStore.getState()).toMatchObject({
        isDialogOpen: true,
        errorCode: null,
        notice: null,
        hasLinkError: false,
      });

      showFreePlanLimit();

      expect(useSubscriptionStore.getState().notice).toBe(SubscriptionNotice.PLAN_LIMIT);
    });
  });

  describe('기간 만료 재평가', () => {
    it('혜택이 끝나는 시각에 화면 판정(boolean 셀렉터)도 잠금으로 바뀐다', async () => {
      const now = Date.parse('2026-06-01T00:00:00.000Z');
      const canUseExport = selectCanUseFeature(PaidFeature.EXPORT);

      vi.useFakeTimers({ now, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      fake.setRows(CloudTable.SUBSCRIPTIONS, [
        createSubscriptionRow({
          status: SubscriptionStatus.CANCELED,
          next_charge_at: null,
          current_period_end: new Date(now + 1_000).toISOString(),
        }),
      ]);
      await loadSubscription();

      expect(canUseExport(useSubscriptionStore.getState())).toBe(true);

      vi.advanceTimersByTime(1_001);

      expect(canUseExport(useSubscriptionStore.getState())).toBe(false);
      expect(isFeatureAvailable(PaidFeature.EXPORT)).toBe(false);
    });

    it('ensureSubscriptionLoaded: 아직 읽지 않았으면 읽고, 이미 읽었으면 다시 읽지 않는다', async () => {
      await ensureSubscriptionLoaded();
      await ensureSubscriptionLoaded();

      expect(fake.operationsOf(CloudTable.SUBSCRIPTIONS)).toEqual(['select']);
      expect(useSubscriptionStore.getState().loadState).toBe(LoadState.READY);
    });
  });

  describe('혜택 종료 시각에 다시 읽기', () => {
    const NOW = Date.parse('2026-06-01T00:00:00.000Z');
    const DAY_MS = 24 * 60 * 60 * 1000;
    const PERIOD_END = NOW + 1_000;
    const canUseExport = selectCanUseFeature(PaidFeature.EXPORT);
    const readCanUseExport = () => canUseExport(useSubscriptionStore.getState());
    const countSelects = () => fake.operationsOf(CloudTable.SUBSCRIPTIONS).length;
    const createActiveRow = (periodEndMs: number) =>
      createSubscriptionRow({
        status: SubscriptionStatus.ACTIVE,
        current_period_end: new Date(periodEndMs).toISOString(),
        next_charge_at: new Date(periodEndMs).toISOString(),
      });

    /** 기간 끝 직후의 다시 읽기까지 진행한다 (행은 그대로) */
    const advancePastEarlyRefresh = async () => {
      vi.advanceTimersByTime(PERIOD_END - NOW + SUBSCRIPTION_PERIOD_END_REFRESH_DELAY_MS + 1);
      await flushPromises();
    };

    /** 이전 기간의 유예 끝(기간 끝 + 3시간)까지 진행한다 */
    const advanceToGraceEnd = async () => {
      vi.advanceTimersByTime(PERIOD_END + ACTIVE_RENEWAL_GRACE_MS - Date.now() + 1);
      await flushPromises();
    };

    beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createActiveRow(PERIOD_END)]);
    });

    it('ACTIVE는 기간 끝 직후 한 번 다시 읽어, 갱신된 행을 받으면 유예 끝에도 잠기지 않는다', async () => {
      await loadSubscription();
      fake.setRows(CloudTable.SUBSCRIPTIONS, [createActiveRow(PERIOD_END + 30 * DAY_MS)]);

      vi.advanceTimersByTime(PERIOD_END - NOW + SUBSCRIPTION_PERIOD_END_REFRESH_DELAY_MS - 1);
      await flushPromises();

      expect(countSelects()).toBe(1);

      vi.advanceTimersByTime(2);
      await flushPromises();

      expect(countSelects()).toBe(2);
      expect(useSubscriptionStore.getState().subscription?.currentPeriodEnd).toBe(
        new Date(PERIOD_END + 30 * DAY_MS).toISOString(),
      );

      await advanceToGraceEnd();

      expect(readCanUseExport()).toBe(true);
      expect(countSelects()).toBe(2);
    });

    it('기간 끝 직후에도 낡았으면 유예 끝에 한 번 더 읽고, 그때 갱신된 행을 받으면 잠기지 않는다', async () => {
      await loadSubscription();
      await advancePastEarlyRefresh();

      expect(countSelects()).toBe(2);
      expect(readCanUseExport()).toBe(true);

      fake.setRows(CloudTable.SUBSCRIPTIONS, [createActiveRow(PERIOD_END + 30 * DAY_MS)]);
      await advanceToGraceEnd();

      expect(countSelects()).toBe(3);
      expect(readCanUseExport()).toBe(true);
    });

    it('유예 끝에 다시 읽기가 실패하면 잠기고 타이머를 더 걸지 않는다', async () => {
      await loadSubscription();
      await advancePastEarlyRefresh();
      fake.failNext('select', CloudErrorKind.NETWORK);
      await advanceToGraceEnd();

      expect(useSubscriptionStore.getState().loadState).toBe(LoadState.ERROR);
      expect(readCanUseExport()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('유예 끝까지 행이 낡았으면 잠기고 타이머를 더 걸지 않는다', async () => {
      await loadSubscription();
      await advancePastEarlyRefresh();
      await advanceToGraceEnd();

      expect(countSelects()).toBe(3);
      expect(readCanUseExport()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('타이머는 하나만 둔다: 다시 읽어도 겹치지 않고, 계정 데이터를 지우면 정리된다', async () => {
      await loadSubscription();
      await loadSubscription();
      await refreshSubscriptionOnFocus(NOW + SUBSCRIPTION_FOCUS_REFRESH_INTERVAL_MS);

      expect(vi.getTimerCount()).toBe(1);

      resetUserData();

      expect(vi.getTimerCount()).toBe(0);
    });

    it('기간이 남은 CANCELED는 기간 끝에만 다시 맞춘다 (기간 끝 직후 다시 읽기 없음)', async () => {
      fake.setRows(CloudTable.SUBSCRIPTIONS, [
        createSubscriptionRow({
          status: SubscriptionStatus.CANCELED,
          next_charge_at: null,
          current_period_end: new Date(PERIOD_END).toISOString(),
        }),
      ]);
      await loadSubscription();
      vi.advanceTimersByTime(PERIOD_END - NOW + 1);

      expect(readCanUseExport()).toBe(false);

      await flushPromises();

      expect(countSelects()).toBe(2);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
