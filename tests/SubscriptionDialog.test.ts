import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import type { BillingCheckout } from '@shared/billing/BillingCheckout';
import type { Subscription } from '@shared/billing/Subscription';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import type { AccountUser } from '@renderer/model/AccountUser';
import { BILLING_RETURN_SIGNED_OUT_MESSAGE, createAccountController } from '@renderer/cloud/AccountController';
import type { AuthService } from '@renderer/cloud/AuthService';
import { captureBillingReturn, takePendingBillingCallback } from '@renderer/cloud/BillingReturn';
import { getActiveCloudSession, setActiveCloudSession } from '@renderer/cloud/CloudSession';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { CancelStepFocus } from '@renderer/model/CancelStepFocus';
import { LoadState } from '@renderer/model/LoadState';
import { SubscriptionAction } from '@renderer/model/SubscriptionAction';
import { useAccountStore } from '@renderer/state/AccountStore';
import {
  canCloseSubscriptionDialog,
  resolveCancelStepFocus,
  resolveSubscriptionControls,
} from '@renderer/ui/billing/SubscriptionDialogRule';
import { createFakeGateway, flushPromises } from './CloudFakes';
import { BILLING_KEY, CUSTOMER_KEY, createFakeBillingGateway } from './SubscriptionFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

const WEB: BillingCheckout = { mode: BillingCheckoutMode.IN_APP, isReady: true, subscribePageUrl: null };
const DESKTOP: BillingCheckout = {
  mode: BillingCheckoutMode.EXTERNAL_SITE,
  isReady: true,
  subscribePageUrl: 'https://ridgeline.example.app/?subscribe=1',
};
const PERIOD_END = '2026-02-01T00:00:00.000Z';
const BEFORE_END = Date.parse(PERIOD_END) - 1;

const createSubscription = (overrides: Partial<Subscription> = {}): Subscription => ({
  planInterval: PlanInterval.MONTH,
  status: SubscriptionStatus.ACTIVE,
  currentPeriodStart: '2026-01-01T00:00:00.000Z',
  currentPeriodEnd: PERIOD_END,
  nextChargeAt: PERIOD_END,
  cardIssuerCode: null,
  cardNumberMasked: null,
  ...overrides,
});

describe('구독 대화상자 규칙', () => {
  it('결제 확정(CONFIRM) 중에만 닫을 수 없다', () => {
    expect(canCloseSubscriptionDialog(SubscriptionAction.CONFIRM)).toBe(false);

    for (const action of [null, SubscriptionAction.SUBSCRIBE, SubscriptionAction.CANCEL, SubscriptionAction.RESUME]) {
      expect(canCloseSubscriptionDialog(action)).toBe(true);
    }
  });

  it('해지 확인 단계 진입 → 계속 구독, 벗어나면 → 구독 해지(없거나 막혔으면 대화상자)', () => {
    expect(resolveCancelStepFocus({ isConfirming: true, hasCancelButton: false, isBusy: false })).toBe(
      CancelStepFocus.KEEP_BUTTON,
    );
    expect(resolveCancelStepFocus({ isConfirming: false, hasCancelButton: true, isBusy: false })).toBe(
      CancelStepFocus.CANCEL_BUTTON,
    );
    expect(resolveCancelStepFocus({ isConfirming: false, hasCancelButton: true, isBusy: true })).toBe(
      CancelStepFocus.DIALOG,
    );
    expect(resolveCancelStepFocus({ isConfirming: false, hasCancelButton: false, isBusy: false })).toBe(
      CancelStepFocus.DIALOG,
    );
  });

  it('웹: 구독하기·해지·재개는 행 상태로 정한다', () => {
    const controlsOf = (subscription: Subscription | null, nowMs = BEFORE_END) =>
      resolveSubscriptionControls({ checkout: WEB, loadState: LoadState.READY, subscription, nowMs });

    expect(controlsOf(null)).toEqual({ isReadOnly: false, canSubscribe: true, canCancel: false, canResume: false });
    expect(controlsOf(createSubscription())).toMatchObject({ canSubscribe: false, canCancel: true, canResume: false });
    // 유예가 지난 PAST_DUE도 해지만 할 수 있고 새 구독은 할 수 없다
    expect(controlsOf(createSubscription({ status: SubscriptionStatus.PAST_DUE }), Date.parse(PERIOD_END) + 30 * 86_400_000)).toMatchObject({
      canSubscribe: false,
      canCancel: true,
    });
    expect(controlsOf(createSubscription({ status: SubscriptionStatus.CANCELED }))).toMatchObject({
      canSubscribe: false,
      canCancel: false,
      canResume: true,
    });
    expect(controlsOf(createSubscription({ status: SubscriptionStatus.CANCELED }), Date.parse(PERIOD_END))).toMatchObject({
      canSubscribe: true,
      canResume: false,
    });
  });

  it('데스크탑은 읽기 전용, 상태를 읽지 못했으면 조작 없음', () => {
    expect(
      resolveSubscriptionControls({ checkout: DESKTOP, loadState: LoadState.READY, subscription: createSubscription(), nowMs: BEFORE_END }),
    ).toEqual({ isReadOnly: true, canSubscribe: false, canCancel: false, canResume: false });
    expect(
      resolveSubscriptionControls({ checkout: WEB, loadState: LoadState.ERROR, subscription: null, nowMs: BEFORE_END }),
    ).toEqual({ isReadOnly: false, canSubscribe: false, canCancel: false, canResume: false });
  });
});

describe('결제 복귀 — 확정은 복귀 시점의 로그인 사용자에게만', () => {
  const USER: AccountUser = { id: 'user-1', displayName: '김등산', email: 'a@example.com' };

  const createController = (restoredUser: AccountUser | null) => {
    const billing = createFakeBillingGateway();
    const authService = {
      restoreSession: vi.fn(async () => ({ user: restoredUser, errorMessage: null })),
      setSignInConflictHandler: vi.fn(),
      shouldIgnoreAuthChange: vi.fn(() => false),
      signIn: vi.fn(),
      cancelSignIn: vi.fn(),
      signOut: vi.fn(async () => undefined),
    } as unknown as AuthService;
    const controller = createAccountController({
      authService,
      subscribeAuth: () => () => undefined,
      gateway: createFakeGateway().gateway,
      billing: billing.gateway,
    });

    return { controller, billing };
  };

  const captureSuccess = () => {
    captureBillingReturn({
      getCurrentUrl: () =>
        `https://ridgeline.example/?billing=return&interval=MONTH&billingKey=${BILLING_KEY}&customerKey=${CUSTOMER_KEY}`,
      replaceUrl: vi.fn(),
      intentStorage: null,
    });
  };

  afterEach(() => {
    takePendingBillingCallback();
    setActiveCloudSession(null);
    resetUserData();
  });

  it('로그인이 풀린 채 돌아오면 결과를 바로 버리고 로그인 화면에 다시 진행 안내', async () => {
    const { controller, billing } = createController(null);

    captureSuccess();
    await controller.start();

    expect(useAccountStore.getState()).toMatchObject({
      status: AccountStatus.SIGNED_OUT,
      errorMessage: BILLING_RETURN_SIGNED_OUT_MESSAGE,
    });
    expect(takePendingBillingCallback()).toBeNull();
    expect(billing.gateway.confirm).not.toHaveBeenCalled();
  });

  it('로그인된 채 돌아오면 그 사용자로 한 번 확정한다', async () => {
    const { controller, billing } = createController(USER);

    captureSuccess();
    await controller.start();
    await flushPromises();

    expect(getActiveCloudSession()?.userId).toBe('user-1');
    expect(billing.gateway.confirm).toHaveBeenCalledTimes(1);
  });
});
