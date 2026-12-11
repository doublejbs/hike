import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { confirmBilling } from '../supabase/functions/_shared/BillingConfirmSteps.ts';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import type { BillingDeps, BillingLogFields } from '../supabase/functions/_shared/BillingDeps.ts';
import {
  cancelBilling,
  handlePaymentWebhook,
  prepareBilling,
  resumeBilling,
} from '../supabase/functions/_shared/BillingHandlers.ts';
import { buildOrderIdPrefix } from '../supabase/functions/_shared/BillingOrderId.ts';
import { NEEDS_REVIEW_EVENT } from '../supabase/functions/_shared/BillingPaymentSteps.ts';
import { computePeriodEnd } from '../supabase/functions/_shared/BillingPeriod.ts';
import { MONTHLY_PRICE, YEARLY_PRICE } from '../supabase/functions/_shared/BillingPricing.ts';
import { runRenewal } from '../supabase/functions/_shared/BillingRenewalJob.ts';
import { BillingStoreError } from '../supabase/functions/_shared/BillingStoreError.ts';
import type { BillingStorePort } from '../supabase/functions/_shared/BillingStorePort.ts';
import { PaymentClaimResult } from '../supabase/functions/_shared/PaymentClaimResult.ts';
import { PaymentKind } from '../supabase/functions/_shared/PaymentKind.ts';
import { PaymentStatus } from '../supabase/functions/_shared/PaymentStatus.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import {
  PENDING_STALE_MS,
  RENEWAL_LEASE_MS,
  RENEWAL_TIME_BUDGET_MS,
} from '../supabase/functions/_shared/RenewalContext.ts';
import {
  PAST_DUE_GRACE_MS,
  PROVIDER_CONFIG_RETRY_DELAY_MS,
  RETRY_DELAY_MS,
  createInitialState,
} from '../supabase/functions/_shared/RenewalDecision.ts';
import type { RenewalState } from '../supabase/functions/_shared/RenewalDecision.ts';
import { ReviewReason } from '../supabase/functions/_shared/ReviewReason.ts';
import { SubscriptionStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';
import { SubscriptionWriteResult } from '../supabase/functions/_shared/SubscriptionWriteResult.ts';
import type {
  ChargeBillingRequest,
  ChargeBillingResult,
  DeleteBillingKeyResult,
  FindPaymentResult,
  PaymentProviderClient,
  ProviderPayment,
  VerifyBillingKeyRequest,
  VerifyBillingKeyResult,
} from '../supabase/functions/_shared/PortOneApiClient.ts';
import { ProviderPaymentStatus } from '../supabase/functions/_shared/ProviderPaymentStatus.ts';
import { createMemoryStore } from './BillingMemoryStore.ts';

const USER_ID = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const OTHER_USER_ID = '11111111-2222-4333-8444-555555555555';
const CUSTOMER_KEY = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const NEW_CUSTOMER_KEY = 'ffffffff-0000-4111-8222-333333333333';
const BILLING_KEY = 'fake_billing_key_new';
const OTHER_TAB_BILLING_KEY = 'fake_billing_key_second_tab';
const OLD_BILLING_KEY = 'fake_billing_key_old';
const NOW_MS = Date.parse('2026-12-03T01:00:00Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEBHOOK_SECRET_BYTES = Buffer.from('fake-portone-webhook-secret');
const WEBHOOK_SECRET = `whsec_${WEBHOOK_SECRET_BYTES.toString('base64')}`;
const TODAY_PREFIX = buildOrderIdPrefix(USER_ID, new Date(NOW_MS));
const DB_ERROR_CODE = '08006';

interface PaymentScript {
  verify: (request: VerifyBillingKeyRequest) => VerifyBillingKeyResult | Promise<VerifyBillingKeyResult>;
  charge: (request: ChargeBillingRequest) => ChargeBillingResult | Promise<ChargeBillingResult>;
  find: (orderId: string) => FindPaymentResult;
  remove: (billingKey: string) => DeleteBillingKeyResult;
}

const donePayment = (amount: number, overrides: Partial<ProviderPayment> = {}): ProviderPayment => ({
  paymentKey: 'fake_payment_key',
  status: ProviderPaymentStatus.PAID,
  approvedAt: null,
  totalAmount: amount,
  receiptUrl: 'https://example.test/receipt',
  cardIssuerCode: 'SHINHAN_CARD',
  cardNumberMasked: '43301234****123*',
  isChannelAllowed: true,
  ...overrides,
});

/** chargeBilling의 운영자 확인 승인 결과 (승인된 결제와 사유를 함께 돌려준다) */
const needsReview = (amount: number, reason: ReviewReason): ChargeBillingResult => ({
  ok: false,
  code: reason,
  httpStatus: null,
  approvedPayment: donePayment(amount, { paymentKey: 'fake_mismatch_payment_key' }),
  reviewReason: reason,
});

/** chargeBilling의 금액 불일치 승인 결과 */
const amountMismatch = (amount: number): ChargeBillingResult => needsReview(amount, ReviewReason.AMOUNT_MISMATCH);

const createFakePayments = () => {
  const calls = {
    verify: [] as VerifyBillingKeyRequest[],
    charge: [] as ChargeBillingRequest[],
    find: [] as string[],
    remove: [] as string[],
  };
  const script: PaymentScript = {
    verify: (request) => ({
      ok: true,
      billing: { billingKey: request.billingKey, cardIssuerCode: 'SHINHAN_CARD', cardNumberMasked: '43301234****123*' },
    }),
    charge: (request) => ({ ok: true, payment: donePayment(request.amount) }),
    find: () => ({ ok: true, payment: null }),
    remove: () => ({ ok: true }),
  };
  const payments: PaymentProviderClient = {
    verifyBillingKey: async (request) => {
      calls.verify.push(request);

      return script.verify(request);
    },
    chargeBilling: async (request) => {
      calls.charge.push(request);

      return script.charge(request);
    },
    findPaymentByOrderId: async (orderId) => {
      calls.find.push(orderId);

      return script.find(orderId);
    },
    deleteBillingKey: async (billingKey) => {
      calls.remove.push(billingKey);

      return script.remove(billingKey);
    },
  };

  return { payments, calls, script };
};

let now = NOW_MS;
let memory = createMemoryStore(() => now);
let fake = createFakePayments();
let logs: ({ event: string } & BillingLogFields)[] = [];
let deps: BillingDeps;

const buildDeps = (overrides: Partial<BillingDeps> = {}): BillingDeps => ({
  store: memory.store,
  payments: fake.payments,
  isProviderConfigured: true,
  now: () => now,
  createUuid: () => NEW_CUSTOMER_KEY,
  log: (event, fields = {}) => {
    logs.push({ event, ...fields });
  },
  ...overrides,
});

/** 저장소 메서드 하나를 바꾼 deps (DB 예외·경합 재현용) */
const buildDepsWithStore = (overrides: Partial<BillingStorePort>): BillingDeps =>
  buildDeps({ store: { ...memory.store, ...overrides } });

const throwDbError = async (): Promise<never> => {
  throw new BillingStoreError(DB_ERROR_CODE);
};

const seedCustomer = (billingKey: string | null = null, userId: string = USER_ID): void => {
  memory.customers.set(userId, { customerKey: CUSTOMER_KEY, billingKey });
};

const seedSubscription = (state: RenewalState, userId: string = USER_ID): void => {
  memory.subscriptions.set(userId, {
    userId,
    state,
    cardIssuerCode: 'SHINHAN_CARD',
    cardNumberMasked: '43301234****123*',
    version: 1,
    lease: null,
    leaseUntil: null,
  });
};

/** 같은 날짜 접두사의 끝난 주문을 count건 넣는다 (시도 번호 소진 재현) */
const seedSettledOrders = (prefix: string, count: number, kind: PaymentKind): void => {
  for (let attempt = 0; attempt < count; attempt += 1) {
    memory.payments.push({
      id: `seeded-${attempt}`,
      userId: USER_ID,
      orderId: `${prefix}${attempt}`,
      kind,
      planInterval: PlanInterval.MONTH,
      amount: MONTHLY_PRICE,
      status: PaymentStatus.FAILED,
      createdAt: NOW_MS - HOUR_MS,
      settlement: null,
    });
  }
};

const confirmBody = (interval: PlanInterval = PlanInterval.MONTH, billingKey: string = BILLING_KEY) => ({
  billingKey,
  customerKey: CUSTOMER_KEY,
  interval,
});

const subscriptionOf = (userId: string = USER_ID) => memory.subscriptions.get(userId);

beforeEach(() => {
  now = NOW_MS;
  memory = createMemoryStore(() => now);
  fake = createFakePayments();
  logs = [];
  deps = buildDeps();
});

describe('billing-prepare', () => {
  it('customerKey가 없으면 만들고, 있으면 같은 값을 돌려준다 (계정당 하나)', async () => {
    const first = await prepareBilling(deps, USER_ID, { interval: 'MONTH' });

    expect(first).toEqual({ status: 200, body: { customerKey: NEW_CUSTOMER_KEY } });

    const again = await prepareBilling(buildDeps({ createUuid: () => 'other-uuid-0000-0000-000000000000' }), USER_ID, {
      interval: 'YEAR',
    });

    expect(again.body).toEqual({ customerKey: NEW_CUSTOMER_KEY });
  });

  it('잘못된 주기는 400 INVALID_REQUEST', async () => {
    expect(await prepareBilling(deps, USER_ID, { interval: 'WEEK' })).toEqual({
      status: 400,
      body: { code: BillingErrorCode.INVALID_REQUEST },
    });
  });

  it('ACTIVE·PAST_DUE(유예와 무관)·기간이 남은 CANCELED는 409 ALREADY_SUBSCRIBED', async () => {
    const base = createInitialState(NOW_MS - 60 * DAY_MS, PlanInterval.MONTH);
    const states: RenewalState[] = [
      createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH),
      // 기간 끝 + 4일 유예가 지났어도 PAST_DUE는 아직 청구 대상이다
      { ...base, status: SubscriptionStatus.PAST_DUE, retryCount: 3 },
      { ...createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED },
    ];

    expect(now).toBeGreaterThan(base.currentPeriodEnd + PAST_DUE_GRACE_MS);

    for (const state of states) {
      seedSubscription(state);
      expect(await prepareBilling(deps, USER_ID, { interval: 'MONTH' })).toEqual({
        status: 409,
        body: { code: BillingErrorCode.ALREADY_SUBSCRIBED },
      });
    }
  });

  it('EXPIRED·기간이 끝난 CANCELED는 다시 구독할 수 있다', async () => {
    const old = createInitialState(NOW_MS - 90 * DAY_MS, PlanInterval.MONTH);

    for (const status of [SubscriptionStatus.EXPIRED, SubscriptionStatus.CANCELED]) {
      seedSubscription({ ...old, status });
      expect((await prepareBilling(deps, USER_ID, { interval: 'MONTH' })).status).toBe(200);
    }
  });

  it('포트원 API Secret·Store ID가 없으면 503 NOT_CONFIGURED', async () => {
    expect(await prepareBilling(buildDeps({ isProviderConfigured: false }), USER_ID, { interval: 'MONTH' })).toEqual({
      status: 503,
      body: { code: BillingErrorCode.NOT_CONFIGURED },
    });
  });
});

describe('billing-confirm', () => {
  it('빌링키 검증 → 첫 결제(서버 금액) → 구독 ACTIVE·첫 주기, 결제 DONE', async () => {
    seedCustomer();

    const result = await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR));
    const orderId = `${TODAY_PREFIX}0`;

    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(orderId).toMatch(/^rl[0-9a-z]{25}202612030$/);
    expect(fake.calls.verify).toEqual([{ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY }]);
    expect(fake.calls.charge).toEqual([
      {
        billingKey: BILLING_KEY,
        customerKey: CUSTOMER_KEY,
        amount: YEARLY_PRICE,
        orderId,
        orderName: 'Trail Studio Plus 연 구독',
      },
    ]);

    const subscription = subscriptionOf();

    expect(subscription?.state).toEqual(createInitialState(NOW_MS, PlanInterval.YEAR));
    expect(subscription?.version).toBe(1);
    expect(subscription?.cardNumberMasked).toBe('43301234****123*');
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
    expect(memory.payments).toHaveLength(1);
    expect(memory.payments[0]).toMatchObject({ status: PaymentStatus.DONE, kind: PaymentKind.FIRST, amount: YEARLY_PRICE });
  });

  it('승인 시각(approvedAt)이 있으면 그 시각을 anchor로 쓴다', async () => {
    seedCustomer();
    fake.script.charge = (request) => ({
      ok: true,
      payment: donePayment(request.amount, { approvedAt: '2026-12-03T10:00:05+09:00' }),
    });

    await confirmBilling(deps, USER_ID, confirmBody());

    expect(subscriptionOf()?.state.anchorAt).toBe(Date.parse('2026-12-03T01:00:05Z'));
  });

  it('기간이 남은 CANCELED는 포트원을 부르지 않고 ALREADY_SUBSCRIBED', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({
      code: BillingErrorCode.ALREADY_SUBSCRIBED,
    });
    expect(fake.calls.verify).toHaveLength(0);
    expect(memory.payments).toHaveLength(0);
  });

  it('PAST_DUE는 유예(4일)가 지나도 새 구독을 거부한다 (먼저 만료돼야 한다)', async () => {
    seedCustomer(OLD_BILLING_KEY);

    const base = createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH);

    seedSubscription({ ...base, status: SubscriptionStatus.PAST_DUE, retryCount: 3 });
    expect(now).toBeGreaterThan(base.currentPeriodEnd + PAST_DUE_GRACE_MS);
    expect(await confirmBilling(deps, USER_ID, confirmBody())).toEqual({
      status: 409,
      body: { code: BillingErrorCode.ALREADY_SUBSCRIBED },
    });
    expect(fake.calls.verify).toHaveLength(0);
  });

  it('customerKey가 이 계정 것이 아니면 포트원 호출 전에 403 CUSTOMER_KEY_MISMATCH', async () => {
    seedCustomer();

    const result = await confirmBilling(deps, USER_ID, { ...confirmBody(), customerKey: NEW_CUSTOMER_KEY });

    expect(result).toEqual({ status: 403, body: { code: BillingErrorCode.CUSTOMER_KEY_MISMATCH } });
    expect(fake.calls.verify).toHaveLength(0);
    expect(memory.payments).toHaveLength(0);
  });

  it('customerKey가 아직 없는 계정(prepare 전)도 CUSTOMER_KEY_MISMATCH', async () => {
    expect((await confirmBilling(deps, USER_ID, confirmBody())).status).toBe(403);
  });

  it('잘못된 본문은 400', async () => {
    seedCustomer();
    expect((await confirmBilling(deps, USER_ID, { ...confirmBody(), billingKey: '' })).status).toBe(400);
    expect((await confirmBilling(deps, USER_ID, { ...confirmBody(), billingKey: 'x'.repeat(201) })).status).toBe(400);
    expect((await confirmBilling(deps, USER_ID, { billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY })).status).toBe(400);
    // 이전 형식(authKey)은 받지 않는다
    expect((await confirmBilling(deps, USER_ID, { authKey: 'x', customerKey: CUSTOMER_KEY, interval: 'MONTH' })).status).toBe(400);
  });

  it('서로 다른 빌링키로 동시에 확정해도 한 번만 결제한다 (진행 중 결제는 UNKNOWN)', async () => {
    seedCustomer();

    let releaseCharge: () => void = () => undefined;
    const chargeGate = new Promise<void>((resolve) => {
      releaseCharge = resolve;
    });

    fake.script.charge = async (request) => {
      await chargeGate;

      return { ok: true, payment: donePayment(request.amount) };
    };

    const first = confirmBilling(deps, USER_ID, confirmBody(PlanInterval.MONTH, BILLING_KEY));
    const secondResult = await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR, OTHER_TAB_BILLING_KEY));

    releaseCharge();

    const firstResult = await first;

    expect(firstResult.status).toBe(200);
    expect(secondResult).toEqual({ status: 500, body: { code: BillingErrorCode.UNKNOWN } });
    expect(fake.calls.verify.map((request) => request.billingKey)).toEqual([BILLING_KEY]);
    expect(fake.calls.charge).toHaveLength(1);
    expect(memory.payments).toHaveLength(1);
  });

  it('첫 확정이 끝난 직후 다른 빌링키로 확정하면 ALREADY_SUBSCRIBED (청구 없음)', async () => {
    seedCustomer();

    expect((await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.MONTH, BILLING_KEY))).status).toBe(200);
    expect(await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR, OTHER_TAB_BILLING_KEY))).toEqual({
      status: 409,
      body: { code: BillingErrorCode.ALREADY_SUBSCRIBED },
    });
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('첫 확정이 구독을 쓴 뒤 결제를 닫기 직전에 두 번째가 선점해도 청구하지 않는다', async () => {
    seedCustomer();

    let secondResult: Awaited<ReturnType<typeof confirmBilling>> | null = null;
    const racingDeps = buildDepsWithStore({
      settlePayment: async (orderId, settlement) => {
        // 두 번째 탭: 빠른 거부를 건너뛴 채 바로 선점 RPC까지 가는 경우와 같다 (구독은 이미 ACTIVE)
        secondResult = await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR, OTHER_TAB_BILLING_KEY));

        return memory.store.settlePayment(orderId, settlement);
      },
    });

    expect((await confirmBilling(racingDeps, USER_ID, confirmBody())).status).toBe(200);
    expect(secondResult).toEqual({ status: 409, body: { code: BillingErrorCode.ALREADY_SUBSCRIBED } });
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('선점 RPC가 이미 구독 중을 보면(빠른 거부 뒤 상태가 바뀜) ALREADY_SUBSCRIBED', async () => {
    seedCustomer();

    const lateDeps = buildDepsWithStore({ findSubscription: async () => null });

    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));
    expect((await confirmBilling(lateDeps, USER_ID, confirmBody())).body).toEqual({
      code: BillingErrorCode.ALREADY_SUBSCRIBED,
    });
    expect(fake.calls.verify).toHaveLength(0);
  });

  it('결제 실패가 확정되면 FAILED, 방금 발급한 빌링키를 지우고 구독을 만들지 않는다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });

    const result = await confirmBilling(deps, USER_ID, confirmBody());

    expect(result).toEqual({ status: 402, body: { code: BillingErrorCode.CARD_REJECTED } });
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
    expect(memory.payments[0]?.settlement?.failureCode).toBe('PG_REJECTED');
    expect(logs).toContainEqual({ event: 'confirm_charge_failed', code: 'PG_REJECTED' });
  });

  it('실패 뒤 같은 날 다시 시도하면 다음 시도 번호로 주문한다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });
    await confirmBilling(deps, USER_ID, confirmBody());
    fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).status).toBe(200);
    expect(fake.calls.charge.map((request) => request.orderId.slice(-2))).toEqual(['30', '31']);
  });

  it('같은 날 시도 번호 0–9를 다 쓰면 포트원 호출 없이 PAYMENT_FAILED', async () => {
    seedCustomer();
    seedSettledOrders(TODAY_PREFIX, 10, PaymentKind.FIRST);

    expect(await confirmBilling(deps, USER_ID, confirmBody())).toEqual({
      status: 402,
      body: { code: BillingErrorCode.PAYMENT_FAILED },
    });
    expect(fake.calls.verify).toHaveLength(0);
    expect(logs).toContainEqual({ event: 'confirm_claim_rejected', code: PaymentClaimResult.ATTEMPTS_EXHAUSTED });
  });

  it('결제 실패 시 남아 있던 이전 빌링키는 되돌린다', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });

    await confirmBilling(deps, USER_ID, confirmBody());

    expect(memory.customers.get(USER_ID)?.billingKey).toBe(OLD_BILLING_KEY);
  });

  it('성공하면 끝난 이전 구독의 빌링키를 포트원에서 지우고 기존 행을 기대 버전으로 덮어쓴다', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).status).toBe(200);
    expect(fake.calls.remove).toEqual([OLD_BILLING_KEY]);
    expect(subscriptionOf()?.state).toEqual(createInitialState(NOW_MS, PlanInterval.MONTH));
    expect(subscriptionOf()?.version).toBe(2);
  });

  it('결과 불명(응답 없음·5xx·멱등 처리 중)이면 PENDING·빌링키를 남기고 UNKNOWN', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });

    const result = await confirmBilling(deps, USER_ID, confirmBody());

    expect(result).toEqual({ status: 500, body: { code: BillingErrorCode.UNKNOWN } });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
    expect(fake.calls.remove).toHaveLength(0);
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
    // 결과를 확인하기 전에는 다시 결제하지 않는다
    expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('빌링키 검증 실패(남의·없는·삭제된 빌링키)는 청구 없이 FAILED, 빌링키를 지우지 않고 CUSTOMER_KEY_MISMATCH', async () => {
    seedCustomer(OLD_BILLING_KEY);
    fake.script.verify = () => ({ ok: false, code: 'BILLING_KEY_MISMATCH', httpStatus: null });

    expect(await confirmBilling(deps, USER_ID, confirmBody())).toEqual({
      status: 403,
      body: { code: BillingErrorCode.CUSTOMER_KEY_MISMATCH },
    });
    expect(fake.calls.charge).toHaveLength(0);
    expect(fake.calls.remove).toHaveLength(0);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(OLD_BILLING_KEY);
    expect(memory.payments[0]).toMatchObject({
      status: PaymentStatus.FAILED,
      settlement: { failureCode: 'BILLING_KEY_MISMATCH' },
    });
  });

  it('빌링키 조회를 못 하면(결과 불명) 청구 없이 FAILED로 닫고 UNKNOWN', async () => {
    seedCustomer();
    fake.script.verify = () => ({ ok: false, code: 'NETWORK', httpStatus: null });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(fake.calls.charge).toHaveLength(0);
    expect(fake.calls.remove).toHaveLength(0);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
  });

  it('결제창이 이전과 같은 빌링키를 돌려줘 결제가 실패하면 그 빌링키는 지우지 않는다', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });

    expect((await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.MONTH, OLD_BILLING_KEY))).body).toEqual({
      code: BillingErrorCode.CARD_REJECTED,
    });
    expect(fake.calls.remove).toHaveLength(0);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(OLD_BILLING_KEY);
  });

  it('금액이 다른 승인은 NEEDS_REVIEW(paymentKey 기록)로 두고 새 빌링키를 지운다', async () => {
    seedCustomer();
    fake.script.charge = () => amountMismatch(1);

    expect(await confirmBilling(deps, USER_ID, confirmBody())).toEqual({
      status: 402,
      body: { code: BillingErrorCode.PAYMENT_FAILED },
    });

    const payment = memory.payments[0];

    expect(payment?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(payment?.settlement).toMatchObject({
      paymentKey: 'fake_mismatch_payment_key',
      failureCode: ReviewReason.AMOUNT_MISMATCH,
    });
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
    expect(logs).toContainEqual({ event: NEEDS_REVIEW_EVENT, code: ReviewReason.AMOUNT_MISMATCH, paymentId: payment?.id });
  });

  it.each(['UNAUTHORIZED', 'FORBIDDEN', 'CHANNEL_NOT_FOUND'])(
    '청구가 운영자 설정 오류(%s)면 503 NOT_CONFIGURED로 알린다',
    async (code) => {
      seedCustomer();
      fake.script.charge = () => ({ ok: false, code, httpStatus: 401 });

      expect(await confirmBilling(deps, USER_ID, confirmBody())).toEqual({
        status: 503,
        body: { code: BillingErrorCode.NOT_CONFIGURED },
      });
      expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
      expect(memory.subscriptions.has(USER_ID)).toBe(false);
    },
  );

  it('빌링키 조회가 운영자 설정 오류면 503 NOT_CONFIGURED (청구하지 않는다)', async () => {
    seedCustomer();
    fake.script.verify = () => ({ ok: false, code: 'UNAUTHORIZED', httpStatus: 401 });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({ code: BillingErrorCode.NOT_CONFIGURED });
    expect(fake.calls.charge).toHaveLength(0);
  });

  it.each([ReviewReason.TEST_CHANNEL, ReviewReason.PAYMENT_BILLING_KEY_MISMATCH])(
    '%s 승인은 구독을 만들지 않고 그 사유로 NEEDS_REVIEW, 새 빌링키를 지운다',
    async (reason) => {
      seedCustomer();
      fake.script.charge = (request) => needsReview(request.amount, reason);

      expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({ code: BillingErrorCode.PAYMENT_FAILED });
      expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
      expect(memory.payments[0]?.settlement?.failureCode).toBe(reason);
      expect(memory.subscriptions.has(USER_ID)).toBe(false);
      expect(fake.calls.remove).toEqual([BILLING_KEY]);
      expect(fake.calls.charge).toHaveLength(1);
    },
  );

  it('검증 직후 DB 예외(청구 전)면 새 빌링키를 포트원에서 지우고 결제를 FAILED로 닫는다', async () => {
    seedCustomer();

    const failingDeps = buildDepsWithStore({ setBillingKey: throwDbError });

    await expect(confirmBilling(failingDeps, USER_ID, confirmBody())).rejects.toThrow(BillingStoreError);
    expect(fake.calls.charge).toHaveLength(0);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
  });

  it('승인 뒤 DB 예외면 빌링키를 지우지 않고 PENDING으로 남긴다 (billing-renew가 회수)', async () => {
    seedCustomer();

    const failingDeps = buildDepsWithStore({ writeSubscription: throwDbError });

    await expect(confirmBilling(failingDeps, USER_ID, confirmBody())).rejects.toThrow(BillingStoreError);
    expect(fake.calls.charge).toHaveLength(1);
    expect(fake.calls.remove).toHaveLength(0);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
  });

  it('결과 불명 뒤 DB 예외도 빌링키를 지우지 않는다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });

    const failingDeps = buildDeps({
      log: (event) => {
        if (event === 'confirm_charge_unknown') {
          throw new BillingStoreError(DB_ERROR_CODE);
        }
      },
    });

    await expect(confirmBilling(failingDeps, USER_ID, confirmBody())).rejects.toThrow(BillingStoreError);
    expect(fake.calls.remove).toHaveLength(0);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
  });

  it('실패 확정 뒤 DB 예외면 새 빌링키를 포트원에서 지우고 저장값도 이전 키로 되돌린다', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });

    const failingDeps = buildDepsWithStore({ settlePayment: throwDbError });

    await expect(confirmBilling(failingDeps, USER_ID, confirmBody())).rejects.toThrow(BillingStoreError);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    // 지워진 새 키가 DB에 남지 않는다
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(OLD_BILLING_KEY);
    // 결제 닫기도 실패했으므로 PENDING으로 남아 billing-renew가 정리한다
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    expect(logs).toContainEqual({ event: 'confirm_cleanup_failed', code: DB_ERROR_CODE });
  });

  it('청구 전 DB 예외 정리에서 처음 키가 없던 계정은 저장값을 비운다', async () => {
    seedCustomer();

    let isFirstSet = true;
    const failingDeps = buildDepsWithStore({
      setBillingKey: async (userId, billingKey) => {
        // 새 키 저장은 반영된 뒤 응답에서 예외가 난 경우
        await memory.store.setBillingKey(userId, billingKey);

        if (isFirstSet) {
          isFirstSet = false;
          throw new BillingStoreError(DB_ERROR_CODE);
        }
      },
    });

    await expect(confirmBilling(failingDeps, USER_ID, confirmBody())).rejects.toThrow(BillingStoreError);
    expect(fake.calls.charge).toHaveLength(0);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
  });

  it('로그에는 이벤트·코드·결제 행 id만 남는다 (키·사용자 ID·주문번호 없음)', async () => {
    seedCustomer();
    fake.script.charge = () => amountMismatch(1);
    await confirmBilling(deps, USER_ID, confirmBody());

    const text = JSON.stringify(logs);

    for (const secret of [BILLING_KEY, CUSTOMER_KEY, USER_ID, TODAY_PREFIX, 'fake_mismatch_payment_key']) {
      expect(text).not.toContain(secret);
    }

    for (const entry of logs) {
      expect(Object.keys(entry).every((key) => ['event', 'code', 'paymentId'].includes(key))).toBe(true);
    }
  });
});

describe('billing-cancel·resume', () => {
  it('ACTIVE → CANCELED (다음 청구 없음), 재개하면 ACTIVE·다음 청구 = 기간 끝', async () => {
    seedCustomer(BILLING_KEY);

    const initial = createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH);

    seedSubscription(initial);

    expect(await cancelBilling(deps, USER_ID)).toEqual({ status: 200, body: { ok: true } });
    expect(subscriptionOf()?.state).toMatchObject({
      status: SubscriptionStatus.CANCELED,
      nextChargeAt: null,
      currentPeriodEnd: initial.currentPeriodEnd,
    });
    expect(subscriptionOf()?.version).toBe(2);
    expect(fake.calls.remove).toHaveLength(0);

    expect(await resumeBilling(deps, USER_ID)).toEqual({ status: 200, body: { ok: true } });
    expect(subscriptionOf()?.state).toEqual(initial);
    expect(subscriptionOf()?.version).toBe(3);
  });

  it('PAST_DUE에서 해지하면 바로 EXPIRED·빌링키 삭제', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription({
      ...createInitialState(NOW_MS - 32 * DAY_MS, PlanInterval.MONTH),
      status: SubscriptionStatus.PAST_DUE,
      retryCount: 1,
    });

    expect((await cancelBilling(deps, USER_ID)).status).toBe(200);
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.EXPIRED);
    expect(subscriptionOf()?.state.nextChargeAt).toBeNull();
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
  });

  it('PAST_DUE 해지는 쓰기 전에 읽은 빌링키를 지운다 (쓰기 중 바뀐 키는 건드리지 않는다)', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription({
      ...createInitialState(NOW_MS - 32 * DAY_MS, PlanInterval.MONTH),
      status: SubscriptionStatus.PAST_DUE,
      retryCount: 1,
    });
    memory.hooks.beforeWrite = async () => {
      await memory.store.setBillingKey(USER_ID, OLD_BILLING_KEY);
    };

    expect((await cancelBilling(deps, USER_ID)).status).toBe(200);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(OLD_BILLING_KEY);
  });

  it('구독 없음·CANCELED·EXPIRED의 해지는 409 NOT_SUBSCRIBED', async () => {
    expect(await cancelBilling(deps, USER_ID)).toEqual({ status: 409, body: { code: BillingErrorCode.NOT_SUBSCRIBED } });

    for (const status of [SubscriptionStatus.CANCELED, SubscriptionStatus.EXPIRED]) {
      seedSubscription({ ...createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH), status });
      expect((await cancelBilling(deps, USER_ID)).body).toEqual({ code: BillingErrorCode.NOT_SUBSCRIBED });
    }
  });

  it('결과 확인 전 결제가 있으면 해지하지 않는다 (UNKNOWN)', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - 31 * DAY_MS, PlanInterval.MONTH));
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    expect((await cancelBilling(deps, USER_ID)).body).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('갱신 스케줄러가 점유 중이면 해지하지 않는다 (UNKNOWN)', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - 31 * DAY_MS, PlanInterval.MONTH));
    await memory.store.claimRenewals(50, RENEWAL_LEASE_MS);

    expect((await cancelBilling(deps, USER_ID)).body).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(logs).toContainEqual({ event: 'subscription_write_leased' });
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('해지가 읽은 뒤 갱신이 반영되면, 다시 읽어 갱신 결과(새 주기)를 지킨 채 해지한다', async () => {
    seedCustomer(BILLING_KEY);

    const initial = createInitialState(Date.parse('2026-11-03T01:00:00Z'), PlanInterval.MONTH);

    seedSubscription(initial);
    // 해지가 version 1을 읽고 쓰기 직전에 갱신 실행이 끝까지 돈다 (청구 성공 → 주기 1, version 2)
    memory.hooks.beforeWrite = async () => {
      expect((await runRenewal(deps)).body).toMatchObject({ charged: 1 });
    };

    expect(await cancelBilling(deps, USER_ID)).toEqual({ status: 200, body: { ok: true } });

    const state = subscriptionOf()?.state;

    expect(fake.calls.charge).toHaveLength(1);
    expect(state).toMatchObject({ status: SubscriptionStatus.CANCELED, cycleIndex: 1, nextChargeAt: null });
    expect(state?.currentPeriodEnd).toBe(computePeriodEnd(new Date(initial.anchorAt), PlanInterval.MONTH, 1).getTime());
    expect(subscriptionOf()?.version).toBe(3);
  });

  it('쓰기 충돌이 계속되면 UNKNOWN', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));

    const conflictDeps = buildDepsWithStore({ writeSubscription: async () => SubscriptionWriteResult.CONFLICT });

    expect((await cancelBilling(conflictDeps, USER_ID)).body).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(logs).toContainEqual({ event: 'subscription_write_conflict' });
  });

  it('기간이 끝난 CANCELED·빌링키가 없는 CANCELED는 재개할 수 없다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    expect((await resumeBilling(deps, USER_ID)).body).toEqual({ code: BillingErrorCode.NOT_SUBSCRIBED });

    seedCustomer(null);
    seedSubscription({ ...createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    expect((await resumeBilling(deps, USER_ID)).body).toEqual({ code: BillingErrorCode.NOT_SUBSCRIBED });
  });

  it('ACTIVE의 재개는 NOT_SUBSCRIBED', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));
    expect((await resumeBilling(deps, USER_ID)).status).toBe(409);
  });
});

describe('billing-renew', () => {
  const dueMonthly = (): RenewalState => {
    const state = createInitialState(Date.parse('2026-11-03T01:00:00Z'), PlanInterval.MONTH);

    expect(state.nextChargeAt).toBe(NOW_MS);

    return state;
  };

  /** 갱신 청구를 결과 불명으로 남긴다 (PENDING RENEWAL) */
  const leaveUnknownRenewal = async (): Promise<void> => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await runRenewal(deps);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
  };

  it('청구 시각이 된 ACTIVE를 청구하고 다음 주기로 넘긴다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());

    const result = await runRenewal(deps);
    // 주문번호의 날짜 = 새 주기 시작(KST 12/3)
    const orderId = `${buildOrderIdPrefix(USER_ID, new Date(NOW_MS))}0`;

    expect(orderId.endsWith('202612030')).toBe(true);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ claimed: 1, charged: 1, failed: 0, needsReview: 0 });
    expect(fake.calls.charge).toEqual([
      {
        billingKey: BILLING_KEY,
        customerKey: CUSTOMER_KEY,
        amount: MONTHLY_PRICE,
        orderId,
        orderName: 'Trail Studio Plus 월 구독',
      },
    ]);

    const row = subscriptionOf();

    expect(row?.state).toMatchObject({ status: SubscriptionStatus.ACTIVE, cycleIndex: 1, retryCount: 0 });
    expect(row?.lease).toBeNull();
    expect(row?.version).toBe(2);
    expect(memory.payments[0]).toMatchObject({ status: PaymentStatus.DONE, kind: PaymentKind.RENEWAL });
  });

  it('두 번 연달아 실행해도 한 번만 청구한다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());

    await runRenewal(deps);
    await runRenewal(deps);

    expect(fake.calls.charge).toHaveLength(1);
  });

  it('크론이 오래 멈췄다 재개되면 밀린 주기를 한 번만 청구하고 건너뛴다', async () => {
    seedCustomer(BILLING_KEY);

    const anchor = Date.parse('2026-06-03T01:00:00Z');

    seedSubscription(createInitialState(anchor, PlanInterval.MONTH));

    await runRenewal(deps);
    await runRenewal(deps);

    expect(fake.calls.charge).toHaveLength(1);

    const state = subscriptionOf()?.state;

    // 6/3 anchor, 지금 12/3: 주기 6 = 12/3 – 1/3
    expect(state?.cycleIndex).toBe(6);
    expect(state?.currentPeriodEnd).toBe(computePeriodEnd(new Date(anchor), PlanInterval.MONTH, 6).getTime());
    expect(state?.currentPeriodEnd).toBeGreaterThan(now);
  });

  it('실패하면 PAST_DUE·24시간 뒤 재시도, 4번째 실패에 EXPIRED·빌링키 삭제', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await runRenewal(deps);

      const state = subscriptionOf()?.state;

      expect(state?.status).toBe(SubscriptionStatus.PAST_DUE);
      expect(state?.retryCount).toBe(attempt);
      expect(state?.nextChargeAt).toBe(now + RETRY_DELAY_MS);
      // 재시도 시각 전에는 청구하지 않는다
      await runRenewal(deps);
      expect(fake.calls.charge).toHaveLength(attempt);
      now += RETRY_DELAY_MS;
    }

    await runRenewal(deps);

    expect(fake.calls.charge).toHaveLength(4);
    expect(new Set(fake.calls.charge.map((request) => request.orderId)).size).toBe(4);
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.EXPIRED);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    expect(memory.payments.every((row) => row.status === PaymentStatus.FAILED)).toBe(true);
  });

  it('같은 날 시도 번호 0–9를 다 쓰면 청구 없이 실패(ATTEMPTS_EXHAUSTED)로 센다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    seedSettledOrders(TODAY_PREFIX, 10, PaymentKind.RENEWAL);

    expect((await runRenewal(deps)).body).toMatchObject({ failed: 1, charged: 0 });
    expect(fake.calls.charge).toHaveLength(0);
    expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.PAST_DUE, retryCount: 1 });
    expect(logs).toContainEqual({ event: 'renewal_attempts_exhausted', code: PaymentClaimResult.ATTEMPTS_EXHAUSTED });
  });

  it('결과 불명이면 PENDING을 남기고, 조회해 DONE이면 다시 청구하지 않고 성공 처리한다', async () => {
    await leaveUnknownRenewal();
    expect(subscriptionOf()?.state.cycleIndex).toBe(0);
    expect(subscriptionOf()?.lease).toBeNull();

    // 오래되기 전에는 조회하지 않고 새로 청구하지도 않는다
    now += PENDING_STALE_MS / 2;
    await runRenewal(deps);
    expect(fake.calls.find).toHaveLength(0);
    expect(fake.calls.charge).toHaveLength(1);

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE) });
    await runRenewal(deps);

    expect(fake.calls.find).toEqual([memory.payments[0]?.orderId]);
    expect(fake.calls.charge).toHaveLength(1);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.DONE);
    expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.ACTIVE, cycleIndex: 1 });
  });

  it('PENDING 조회 결과 결제가 없으면 FAILED로 닫고 실패 처리한 뒤 다음 실행에서 다시 청구한다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    fake.script.charge = () => ({ ok: false, code: 'PROVIDER_ERROR', httpStatus: 500 });
    await runRenewal(deps);

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: null });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
    expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.PAST_DUE, retryCount: 1 });
    expect(fake.calls.charge).toHaveLength(1);

    now += RETRY_DELAY_MS;
    fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });
    await runRenewal(deps);
    expect(fake.calls.charge).toHaveLength(2);
    expect(fake.calls.charge[1]?.orderId).not.toBe(fake.calls.charge[0]?.orderId);
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('PENDING 조회가 진행 중(준비·대기)이면 그대로 두고 다시 청구하지 않는다', async () => {
    await leaveUnknownRenewal();

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({
      ok: true,
      payment: donePayment(MONTHLY_PRICE, { status: ProviderPaymentStatus.IN_PROGRESS }),
    });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('PENDING 조회 결과가 결제 실패·전액 취소면 그 상태를 실패 코드로 닫는다', async () => {
    for (const status of [ProviderPaymentStatus.FAILED, ProviderPaymentStatus.CANCELLED]) {
      now = NOW_MS;
      memory = createMemoryStore(() => now);
      fake = createFakePayments();
      deps = buildDeps();
      await leaveUnknownRenewal();

      now = NOW_MS + HOUR_MS;
      fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE, { status }) });
      await runRenewal(deps);

      expect(memory.payments[0]).toMatchObject({ status: PaymentStatus.FAILED, settlement: { failureCode: status } });
      expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.PAST_DUE, retryCount: 1 });
    }
  });

  it('PENDING 조회 결과가 일부 취소면 승인됐던 결제로 보고 NEEDS_REVIEW (운영자 확인)', async () => {
    await leaveUnknownRenewal();

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({
      ok: true,
      payment: donePayment(MONTHLY_PRICE, { status: ProviderPaymentStatus.PARTIAL_CANCELLED }),
    });
    await runRenewal(deps);

    expect(memory.payments[0]).toMatchObject({
      status: PaymentStatus.NEEDS_REVIEW,
      settlement: { failureCode: ReviewReason.AMOUNT_MISMATCH },
    });
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('PENDING 조회도 실패하면 그대로 두고 청구하지 않는다', async () => {
    await leaveUnknownRenewal();

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    expect(fake.calls.charge).toHaveLength(1);
    expect(subscriptionOf()?.lease).toBeNull();
  });

  describe('구독 쓰기는 됐는데 결제 닫기가 DB 오류로 실패한 갱신', () => {
    const runWithFailingSettle = async (): Promise<void> => {
      seedCustomer(BILLING_KEY);
      seedSubscription(dueMonthly());

      const failingDeps = buildDepsWithStore({ settlePayment: throwDbError });

      expect((await runRenewal(failingDeps)).body).toMatchObject({ skipped: 1 });
      expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    };

    it('성공: 다음 실행이 결제만 DONE으로 닫고 주기를 다시 넘기지 않는다 (해지도 곧 풀린다)', async () => {
      await runWithFailingSettle();
      expect(subscriptionOf()?.state.cycleIndex).toBe(1);

      const version = subscriptionOf()?.version;

      now = NOW_MS + PENDING_STALE_MS + 1;
      fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE) });

      expect((await runRenewal(deps)).body).toMatchObject({ resolved: 1, charged: 0 });
      expect(memory.payments[0]?.status).toBe(PaymentStatus.DONE);
      expect(subscriptionOf()?.state.cycleIndex).toBe(1);
      expect(subscriptionOf()?.version).toBe(version);
      expect(fake.calls.charge).toHaveLength(1);
      expect((await cancelBilling(deps, USER_ID)).status).toBe(200);
    });

    it('실패 확정: 다음 실행이 결제만 FAILED로 닫고 retryCount를 다시 올리지 않는다', async () => {
      fake.script.charge = () => ({ ok: false, code: 'PG_REJECTED', httpStatus: null });
      await runWithFailingSettle();
      expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.PAST_DUE, retryCount: 1 });

      now = NOW_MS + PENDING_STALE_MS + 1;
      fake.script.find = () => ({ ok: true, payment: null });
      await runRenewal(deps);

      expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
      expect(subscriptionOf()?.state.retryCount).toBe(1);
    });

    it('금액 불일치: 다음 실행이 결제만 NEEDS_REVIEW로 닫고 실패를 두 번 반영하지 않는다', async () => {
      fake.script.charge = () => amountMismatch(1);
      await runWithFailingSettle();
      expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.PAST_DUE, retryCount: 1 });
      expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();

      now = NOW_MS + PENDING_STALE_MS + 1;
      fake.script.find = () => ({ ok: true, payment: donePayment(1) });

      expect((await runRenewal(deps)).body).toMatchObject({ needsReview: 1, failed: 0 });
      expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
      expect(subscriptionOf()?.state.retryCount).toBe(1);
    });
  });

  it.each(['UNAUTHORIZED', 'FORBIDDEN', 'CHANNEL_NOT_FOUND'])(
    '운영자 설정 오류(%s)는 고객 실패로 세지 않는다: 결제 행만 닫고 다음 청구 시각을 미룬다',
    async (code) => {
      seedCustomer(BILLING_KEY);
      seedSubscription(dueMonthly());
      fake.script.charge = () => ({ ok: false, code, httpStatus: 403 });

      expect((await runRenewal(deps)).body).toMatchObject({ failed: 0, skipped: 1, charged: 0 });
      expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
      expect(memory.payments[0]?.settlement?.failureCode).toBe(code);
      expect(subscriptionOf()?.state).toMatchObject({
        status: SubscriptionStatus.ACTIVE,
        retryCount: 0,
        nextChargeAt: NOW_MS + PROVIDER_CONFIG_RETRY_DELAY_MS,
      });
      expect(fake.calls.remove).toHaveLength(0);
      expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
      expect(logs).toContainEqual({ event: 'renewal_provider_config_error', code });
      expect(JSON.stringify(logs)).not.toContain(USER_ID);

      // 미룬 시각 전에는 다시 청구하지 않는다(시도 번호를 매시간 쓰지 않음)
      now = NOW_MS + HOUR_MS;
      await runRenewal(deps);
      expect(fake.calls.charge).toHaveLength(1);

      // 설정을 고친 뒤 미룬 시각이 되면 다음 시도 번호로 청구한다
      now = NOW_MS + PROVIDER_CONFIG_RETRY_DELAY_MS;
      fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });

      expect((await runRenewal(deps)).body).toMatchObject({ charged: 1 });
      expect(fake.calls.charge.map((request) => request.orderId)).toEqual([`${TODAY_PREFIX}0`, `${TODAY_PREFIX}1`]);
    },
  );

  it.each([ReviewReason.TEST_CHANNEL, ReviewReason.PAYMENT_BILLING_KEY_MISMATCH])(
    '갱신 청구의 %s 승인은 성공으로 보지 않고 NEEDS_REVIEW·빌링키 삭제 (새 주문번호로 다시 청구하지 않음)',
    async (reason) => {
      seedCustomer(BILLING_KEY);
      seedSubscription(dueMonthly());
      fake.script.charge = (request) => needsReview(request.amount, reason);

      expect((await runRenewal(deps)).body).toMatchObject({ needsReview: 1, charged: 0 });
      expect(memory.payments[0]?.settlement?.failureCode).toBe(reason);
      expect(subscriptionOf()?.state.cycleIndex).toBe(0);
      expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();

      now = NOW_MS + RETRY_DELAY_MS;
      await runRenewal(deps);
      expect(fake.calls.charge).toHaveLength(1);
    },
  );

  it('남은 갱신 PENDING이 테스트 채널 승인이면 반영하지 않고 TEST_CHANNEL로 NEEDS_REVIEW', async () => {
    await leaveUnknownRenewal();

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE, { isChannelAllowed: false }) });

    expect((await runRenewal(deps)).body).toMatchObject({ needsReview: 1, charged: 0 });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(memory.payments[0]?.settlement?.failureCode).toBe(ReviewReason.TEST_CHANNEL);
    expect(subscriptionOf()?.state.cycleIndex).toBe(0);
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('오래된 첫 결제 PENDING이 테스트 채널 승인이면 구독을 만들지 않고 TEST_CHANNEL로 NEEDS_REVIEW', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await confirmBilling(deps, USER_ID, confirmBody());
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);

    now = NOW_MS + PENDING_STALE_MS + 1;
    fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE, { isChannelAllowed: false }) });

    expect((await runRenewal(deps)).body).toMatchObject({ needsReview: 1 });
    expect(memory.payments[0]?.settlement?.failureCode).toBe(ReviewReason.TEST_CHANNEL);
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
  });

  it('갱신 청구의 금액 불일치 승인은 NEEDS_REVIEW로 두고 실패 처리·빌링키 삭제', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    fake.script.charge = () => amountMismatch(1);

    // 한 건은 요약의 한 칸에만 센다
    expect((await runRenewal(deps)).body).toMatchObject({ failed: 0, needsReview: 1, charged: 0, skipped: 0 });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(memory.payments[0]?.settlement?.paymentKey).toBe('fake_mismatch_payment_key');
    expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.PAST_DUE, retryCount: 1 });
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
  });

  it('남은 갱신 PENDING의 승인 금액이 다르면 NEEDS_REVIEW·빌링키 삭제', async () => {
    await leaveUnknownRenewal();

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: donePayment(1) });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(memory.payments[0]?.settlement?.failureCode).toBe(ReviewReason.AMOUNT_MISMATCH);
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.PAST_DUE);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
  });

  it('남은 갱신 PENDING의 주기가 현재 구독과 다르면 다음 주기로 넘기고 NEEDS_REVIEW (같은 주기 재청구 없음)', async () => {
    await leaveUnknownRenewal();

    const row = subscriptionOf();

    if (row !== undefined) {
      row.state = { ...row.state, planInterval: PlanInterval.YEAR };
    }

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE) });
    fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });

    expect((await runRenewal(deps)).body).toMatchObject({ needsReview: 1, charged: 0, resolved: 0, skipped: 0 });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(memory.payments[0]?.settlement?.failureCode).toBe(ReviewReason.INTERVAL_MISMATCH);
    expect(subscriptionOf()?.state.cycleIndex).toBe(1);
    expect(subscriptionOf()?.lease).toBeNull();

    // 다음 실행은 같은 주기를 다시 청구하지 않는다
    await runRenewal(deps);
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('요금을 바꿔 배포한 뒤 남은 옛 금액 갱신 PENDING이 승인됐으면 정상 반영한다 (재청구 없음)', async () => {
    await leaveUnknownRenewal();

    const oldAmount = MONTHLY_PRICE - 1000;
    const pending = memory.payments[0];

    if (pending !== undefined) {
      pending.amount = oldAmount;
    }

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: donePayment(oldAmount) });
    fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });

    expect((await runRenewal(deps)).body).toMatchObject({ charged: 1, needsReview: 0 });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.DONE);
    expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.ACTIVE, cycleIndex: 1 });

    await runRenewal(deps);
    expect(fake.calls.charge).toHaveLength(1);
  });

  it('구독이 이미 끝난(EXPIRED) 뒤 확인된 갱신 승인은 NEEDS_REVIEW', async () => {
    await leaveUnknownRenewal();

    const row = subscriptionOf();

    if (row !== undefined) {
      row.state = { ...row.state, status: SubscriptionStatus.EXPIRED, nextChargeAt: null };
    }

    now = NOW_MS + HOUR_MS;
    fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE) });

    expect((await runRenewal(deps)).body).toMatchObject({ resolved: 0, needsReview: 1 });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(memory.payments[0]?.settlement?.failureCode).toBe(ReviewReason.SUBSCRIPTION_NOT_ACTIVE);
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.EXPIRED);
    expect(logs).toContainEqual({
      event: NEEDS_REVIEW_EVENT,
      code: ReviewReason.SUBSCRIPTION_NOT_ACTIVE,
      paymentId: memory.payments[0]?.id,
    });
  });

  describe('기간이 끝난 해지 예약의 만료와 재구독 확정이 겹칠 때', () => {
    const seedEndedCanceled = (): void => {
      seedCustomer(OLD_BILLING_KEY);
      seedSubscription({ ...dueMonthly(), status: SubscriptionStatus.CANCELED, nextChargeAt: null });
    };

    /** confirm을 청구 직전(새 키 저장 뒤)까지 진행시키고 멈춘다 */
    const startGatedConfirm = () => {
      let releaseCharge: () => void = () => undefined;
      let reachedCharge: () => void = () => undefined;
      const chargeGate = new Promise<void>((resolve) => {
        releaseCharge = resolve;
      });
      const atCharge = new Promise<void>((resolve) => {
        reachedCharge = resolve;
      });

      fake.script.charge = async (request) => {
        reachedCharge();
        await chargeGate;

        return { ok: true, payment: donePayment(request.amount) };
      };

      const confirmed = confirmBilling(deps, USER_ID, confirmBody());

      return { confirmed, atCharge, releaseCharge: () => releaseCharge() };
    };

    const expectNewSubscriptionKeepsKey = (): void => {
      expect(fake.calls.remove).not.toContain(BILLING_KEY);
      expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
      expect(subscriptionOf()?.state).toMatchObject({ status: SubscriptionStatus.ACTIVE, cycleIndex: 0 });
    };

    it('첫 결제 PENDING이 있는 계정은 점유하지 않는다 (새 빌링키를 지우지 않음)', async () => {
      seedEndedCanceled();

      const gated = startGatedConfirm();

      await gated.atCharge;
      expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
      expect((await runRenewal(deps)).body).toMatchObject({ claimed: 0, expired: 0 });

      gated.releaseCharge();
      expect((await gated.confirmed).status).toBe(200);
      expectNewSubscriptionKeepsKey();
      // 이전 구독의 키만 지운다
      expect(fake.calls.remove).toEqual([OLD_BILLING_KEY]);
    });

    it('점유 뒤 재구독 확정이 시작돼도 만료 처리 전에 PENDING을 확인해 건너뛴다 (이중 방어)', async () => {
      seedEndedCanceled();

      // 크론이 먼저 점유했다 (그 뒤 confirm이 PENDING 선점·새 키 저장)
      const preClaimed = await memory.store.claimRenewals(50, RENEWAL_LEASE_MS);
      const gated = startGatedConfirm();

      await gated.atCharge;

      // 점유 시점 이후 키가 바뀐 상황을 최악으로 가정: 점유가 새 키를 읽었다
      const staleCandidates = preClaimed.map((candidate) => ({ ...candidate, billingKey: BILLING_KEY }));
      const racingDeps = buildDepsWithStore({ claimRenewals: async () => staleCandidates });

      expect((await runRenewal(racingDeps)).body).toMatchObject({ claimed: 1, expired: 0, skipped: 1 });
      expect(logs).toContainEqual({ event: 'renewal_expire_pending_exists' });

      gated.releaseCharge();
      expect((await gated.confirmed).status).toBe(200);
      expectNewSubscriptionKeepsKey();
    });
  });

  it('기간이 끝난 CANCELED는 EXPIRED·빌링키 삭제 (청구 없음)', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription({ ...dueMonthly(), status: SubscriptionStatus.CANCELED, nextChargeAt: null });

    const result = await runRenewal(deps);

    expect(result.body).toMatchObject({ expired: 1, charged: 0 });
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.EXPIRED);
    expect(fake.calls.charge).toHaveLength(0);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
  });

  it('confirm의 결과 불명 첫 결제는 오래되면 조회해 DONE이면 구독을 만든다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR));

    now = NOW_MS + PENDING_STALE_MS + 1;
    fake.script.find = () => ({
      ok: true,
      payment: donePayment(YEARLY_PRICE, { approvedAt: '2026-12-03T10:00:30+09:00' }),
    });

    const result = await runRenewal(deps);

    expect(result.body).toMatchObject({ resolved: 1 });
    expect(memory.payments[0]?.status).toBe(PaymentStatus.DONE);
    expect(subscriptionOf()?.state).toEqual(createInitialState(Date.parse('2026-12-03T01:00:30Z'), PlanInterval.YEAR));
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
  });

  it('confirm이 구독은 썼지만 결제를 닫지 못했으면, 조회 뒤 구독을 다시 쓰지 않고 결제만 닫는다', async () => {
    seedCustomer();

    const failingDeps = buildDepsWithStore({ settlePayment: throwDbError });

    await expect(confirmBilling(failingDeps, USER_ID, confirmBody())).rejects.toThrow(BillingStoreError);
    expect(subscriptionOf()?.version).toBe(1);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);

    now = NOW_MS + PENDING_STALE_MS + 1;
    fake.script.find = () => ({ ok: true, payment: donePayment(MONTHLY_PRICE) });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.DONE);
    expect(subscriptionOf()?.version).toBe(1);
  });

  it('confirm의 결과 불명 첫 결제가 결제 없음이면 FAILED로 닫고 빌링키를 지운다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await confirmBilling(deps, USER_ID, confirmBody());

    now = NOW_MS + PENDING_STALE_MS + 1;
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    // 이제 다시 구독할 수 있다
    fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });
    expect((await confirmBilling(deps, USER_ID, confirmBody())).status).toBe(200);
  });

  it('첫 결제 PENDING의 금액이 다른 승인은 성공으로 처리하지 않고 NEEDS_REVIEW·빌링키 삭제', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await confirmBilling(deps, USER_ID, confirmBody());

    now = NOW_MS + PENDING_STALE_MS + 1;
    fake.script.find = () => ({ ok: true, payment: donePayment(1) });
    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.NEEDS_REVIEW);
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
  });

  it('다른 실행이 점유한 구독은 건너뛴다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    await memory.store.claimRenewals(50, RENEWAL_LEASE_MS);

    expect((await runRenewal(deps)).body).toMatchObject({ claimed: 0 });
    expect(fake.calls.charge).toHaveLength(0);
  });

  it('점유를 잃으면(토큰 불일치) 구독을 쓰지 않고 결제를 PENDING으로 남긴다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    fake.script.charge = (request) => {
      const row = subscriptionOf();

      if (row !== undefined) {
        row.lease = 'stolen';
      }

      return { ok: true, payment: donePayment(request.amount) };
    };

    await runRenewal(deps);

    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
    expect(subscriptionOf()?.state.cycleIndex).toBe(0);
    expect(logs).toContainEqual({ event: 'renewal_lease_lost' });
  });

  it('청구 중 다른 쓰기로 version이 바뀌면 갱신 결과를 덮어쓰지 않는다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());
    fake.script.charge = (request) => {
      const row = subscriptionOf();

      if (row !== undefined) {
        row.version += 1;
      }

      return { ok: true, payment: donePayment(request.amount) };
    };

    await runRenewal(deps);

    expect(subscriptionOf()?.state.cycleIndex).toBe(0);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.PENDING);
  });

  it('시간 예산을 넘기면 새 건을 시작하지 않고 점유를 푼다', async () => {
    seedCustomer(BILLING_KEY);
    seedCustomer(BILLING_KEY, OTHER_USER_ID);
    seedSubscription(dueMonthly());
    seedSubscription(dueMonthly(), OTHER_USER_ID);
    fake.script.charge = (request) => {
      now += RENEWAL_TIME_BUDGET_MS + 1;

      return { ok: true, payment: donePayment(request.amount) };
    };

    const result = await runRenewal(deps);

    expect(result.body).toMatchObject({ claimed: 2, charged: 1 });
    expect(fake.calls.charge).toHaveLength(1);
    expect([...memory.subscriptions.values()].every((row) => row.lease === null)).toBe(true);
  });

  it('한 건의 DB 오류는 코드만 기록하고 나머지를 계속 처리한다', async () => {
    seedCustomer(BILLING_KEY);
    seedCustomer(BILLING_KEY, OTHER_USER_ID);
    seedSubscription(dueMonthly());
    seedSubscription(dueMonthly(), OTHER_USER_ID);

    let isFirstCall = true;
    const flakyDeps = buildDepsWithStore({
      findPendingPayment: async (userId) => {
        if (isFirstCall) {
          isFirstCall = false;
          throw new BillingStoreError(DB_ERROR_CODE);
        }

        return memory.store.findPendingPayment(userId);
      },
    });

    expect((await runRenewal(flakyDeps)).body).toMatchObject({ claimed: 2, charged: 1, skipped: 1 });
    expect(logs).toContainEqual({ event: 'renewal_item_failed', code: DB_ERROR_CODE });
  });

  it('포트원 API Secret·Store ID가 없으면 아무것도 하지 않고 503', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());

    expect((await runRenewal(buildDeps({ isProviderConfigured: false }))).status).toBe(503);
    expect(subscriptionOf()?.state.cycleIndex).toBe(0);
  });
});

describe('billing-webhook', () => {
  const WEBHOOK_ID = 'msg_fake_webhook_id';
  const timestamp = String(Math.floor(NOW_MS / 1000));
  /** Standard Webhooks 서명 (node:crypto — 구현과 독립된 기준) */
  const sign = (payload: string): string =>
    createHmac('sha256', WEBHOOK_SECRET_BYTES).update(`${WEBHOOK_ID}.${timestamp}.${payload}`).digest('base64');
  const send = (payload: string, signature: string = `v1,${sign(payload)}`, secret: string = WEBHOOK_SECRET) =>
    handlePaymentWebhook(deps, {
      payload,
      webhookId: WEBHOOK_ID,
      webhookTimestamp: timestamp,
      webhookSignature: signature,
      secret,
    });
  const deletedEvent = (billingKey: string) =>
    JSON.stringify({
      type: 'BillingKey.Deleted',
      timestamp: new Date(NOW_MS).toISOString(),
      data: { storeId: 'store-11111111-2222-3333-4444-555555555555', billingKey },
    });

  it('BillingKey.Deleted: 기간이 남은 구독은 CANCELED·다음 청구 없음, 빌링키를 지운다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));

    expect(await send(deletedEvent(BILLING_KEY))).toEqual({ status: 200, body: { ok: true } });
    expect(subscriptionOf()?.state).toMatchObject({
      status: SubscriptionStatus.CANCELED,
      nextChargeAt: null,
    });
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    expect(fake.calls.remove).toHaveLength(0);
    expect(logs).toContainEqual({ event: 'webhook_billing_deleted' });
  });

  it('기간이 끝난 PAST_DUE는 EXPIRED', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 32 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.PAST_DUE });

    await send(deletedEvent(BILLING_KEY));
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.EXPIRED);
  });

  it('그 계정에 결과 확인 전 결제가 있으면 500 (포트원이 다시 보낸다), 상태를 바꾸지 않는다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - 31 * DAY_MS, PlanInterval.MONTH));
    fake.script.charge = () => ({ ok: false, code: 'NETWORK', httpStatus: null });
    await runRenewal(deps);

    expect(await send(deletedEvent(BILLING_KEY))).toEqual({ status: 500, body: { code: BillingErrorCode.UNKNOWN } });
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.ACTIVE);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
    expect(logs).toContainEqual({ event: 'webhook_pending_exists' });
  });

  it('갱신 스케줄러가 점유 중이면 500', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - 31 * DAY_MS, PlanInterval.MONTH));
    await memory.store.claimRenewals(50, RENEWAL_LEASE_MS);

    expect((await send(deletedEvent(BILLING_KEY))).status).toBe(500);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
  });

  it('서명이 틀리면 401, 상태를 바꾸지 않는다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));

    const result = await send(deletedEvent(BILLING_KEY), 'v1,AAAA');

    expect(result).toEqual({ status: 401, body: { code: BillingErrorCode.UNAUTHORIZED } });
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
    expect(logs).toContainEqual({ event: 'webhook_signature_rejected' });
  });

  it('웹훅 시크릿이 없거나 형식이 틀리면 항상 401', async () => {
    seedCustomer(BILLING_KEY);

    const payload = deletedEvent(BILLING_KEY);

    expect((await send(payload, `v1,${sign(payload)}`, '')).status).toBe(401);
    expect((await send(payload, `v1,${sign(payload)}`, 'whsec_***not base64***')).status).toBe(401);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
  });

  it('접두사 없는 base64 웹훅 시크릿도 받는다', async () => {
    seedCustomer(BILLING_KEY);

    const payload = deletedEvent(BILLING_KEY);

    expect((await send(payload, `v1,${sign(payload)}`, WEBHOOK_SECRET_BYTES.toString('base64'))).status).toBe(200);
  });

  it('서명 검증은 원문 문자열로 한다 (공백이 다른 같은 JSON은 거부)', async () => {
    seedCustomer(BILLING_KEY);

    const payload = deletedEvent(BILLING_KEY);
    const reformatted = JSON.stringify(JSON.parse(payload), null, 2);

    expect((await send(reformatted, `v1,${sign(payload)}`)).status).toBe(401);
  });

  it('다른 이벤트·모르는 빌링키·빌링키 없음·type 없음은 200으로 무시한다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));

    const ignored = [
      JSON.stringify({ type: 'Transaction.Paid', data: { paymentId: 'x', billingKey: BILLING_KEY } }),
      JSON.stringify({ type: 'BillingKey.Issued', data: { billingKey: BILLING_KEY } }),
      // 이전 결제사 형식의 이벤트 이름은 처리하지 않는다
      JSON.stringify({ eventType: 'BILLING_DELETED', data: { billingKey: BILLING_KEY } }),
      JSON.stringify({ data: { billingKey: BILLING_KEY } }),
      deletedEvent('unknown_key'),
      JSON.stringify({ type: 'BillingKey.Deleted', data: {} }),
    ];

    for (const payload of ignored) {
      expect(await send(payload)).toEqual({ status: 200, body: { ok: true } });
    }

    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('서명은 맞지만 JSON이 아니면 200으로 무시한다', async () => {
    expect(await send('not-json')).toEqual({ status: 200, body: { ok: true } });
  });
});
