import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { confirmBilling } from '../supabase/functions/_shared/BillingConfirmSteps.ts';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import type { BillingDeps, BillingLogFields } from '../supabase/functions/_shared/BillingDeps.ts';
import {
  cancelBilling,
  handleTossWebhook,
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
import { PAST_DUE_GRACE_MS, RETRY_DELAY_MS, createInitialState } from '../supabase/functions/_shared/RenewalDecision.ts';
import type { RenewalState } from '../supabase/functions/_shared/RenewalDecision.ts';
import { ReviewReason } from '../supabase/functions/_shared/ReviewReason.ts';
import { SubscriptionStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';
import { SubscriptionWriteResult } from '../supabase/functions/_shared/SubscriptionWriteResult.ts';
import type {
  ChargeBillingRequest,
  ChargeBillingResult,
  DeleteBillingKeyResult,
  FindPaymentResult,
  IssueBillingKeyRequest,
  IssueBillingKeyResult,
  TossApiClient,
  TossPayment,
} from '../supabase/functions/_shared/TossApiClient.ts';
import { createMemoryStore } from './BillingMemoryStore.ts';

const USER_ID = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const OTHER_USER_ID = '11111111-2222-4333-8444-555555555555';
const CUSTOMER_KEY = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const NEW_CUSTOMER_KEY = 'ffffffff-0000-4111-8222-333333333333';
const AUTH_KEY = 'fake-auth-key';
const OTHER_AUTH_KEY = 'fake-auth-key-second-tab';
const BILLING_KEY = 'fake_billing_key_new';
const OLD_BILLING_KEY = 'fake_billing_key_old';
const NOW_MS = Date.parse('2026-12-03T01:00:00Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WEBHOOK_KEY = 'fake-webhook-security-key';
const TODAY_PREFIX = buildOrderIdPrefix(USER_ID, new Date(NOW_MS));
const DB_ERROR_CODE = '08006';

interface TossScript {
  issue: (request: IssueBillingKeyRequest) => IssueBillingKeyResult | Promise<IssueBillingKeyResult>;
  charge: (request: ChargeBillingRequest) => ChargeBillingResult | Promise<ChargeBillingResult>;
  find: (orderId: string) => FindPaymentResult;
  remove: (billingKey: string) => DeleteBillingKeyResult;
}

const donePayment = (amount: number, overrides: Partial<TossPayment> = {}): TossPayment => ({
  paymentKey: 'fake_payment_key',
  status: 'DONE',
  approvedAt: null,
  totalAmount: amount,
  receiptUrl: 'https://example.test/receipt',
  cardIssuerCode: '61',
  cardNumberMasked: '43301234****123*',
  ...overrides,
});

/** chargeBilling의 금액 불일치 승인 결과 (승인된 결제를 함께 돌려준다) */
const amountMismatch = (amount: number): ChargeBillingResult => ({
  ok: false,
  code: 'AMOUNT_MISMATCH',
  httpStatus: null,
  approvedPayment: donePayment(amount, { paymentKey: 'fake_mismatch_payment_key' }),
});

const createFakeToss = () => {
  const calls = {
    issue: [] as IssueBillingKeyRequest[],
    charge: [] as ChargeBillingRequest[],
    find: [] as string[],
    remove: [] as string[],
  };
  const script: TossScript = {
    issue: () => ({
      ok: true,
      billing: { billingKey: BILLING_KEY, cardIssuerCode: '61', cardNumberMasked: '43301234****123*' },
    }),
    charge: (request) => ({ ok: true, payment: donePayment(request.amount) }),
    find: () => ({ ok: true, payment: null }),
    remove: () => ({ ok: true }),
  };
  const toss: TossApiClient = {
    issueBillingKey: async (request) => {
      calls.issue.push(request);

      return script.issue(request);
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

  return { toss, calls, script };
};

let now = NOW_MS;
let memory = createMemoryStore(() => now);
let fake = createFakeToss();
let logs: ({ event: string } & BillingLogFields)[] = [];
let deps: BillingDeps;

const buildDeps = (overrides: Partial<BillingDeps> = {}): BillingDeps => ({
  store: memory.store,
  toss: fake.toss,
  isTossConfigured: true,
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
    cardIssuerCode: '61',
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

const confirmBody = (interval: PlanInterval = PlanInterval.MONTH, authKey: string = AUTH_KEY) => ({
  authKey,
  customerKey: CUSTOMER_KEY,
  interval,
});

const subscriptionOf = (userId: string = USER_ID) => memory.subscriptions.get(userId);

beforeEach(() => {
  now = NOW_MS;
  memory = createMemoryStore(() => now);
  fake = createFakeToss();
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

  it('토스 시크릿 키가 없으면 503 NOT_CONFIGURED', async () => {
    expect(await prepareBilling(buildDeps({ isTossConfigured: false }), USER_ID, { interval: 'MONTH' })).toEqual({
      status: 503,
      body: { code: BillingErrorCode.NOT_CONFIGURED },
    });
  });
});

describe('billing-confirm', () => {
  it('빌링키 발급 → 첫 결제(서버 금액) → 구독 ACTIVE·첫 주기, 결제 DONE', async () => {
    seedCustomer();

    const result = await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR));
    const orderId = `${TODAY_PREFIX}0`;

    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(orderId).toBe('rl_7d1f6c1e0d1f4a359a516a3a3c2b9f10_20261203_0');
    // 멱등키는 주문번호 기반의 결정적 값이다
    expect(fake.calls.issue).toEqual([
      { authKey: AUTH_KEY, customerKey: CUSTOMER_KEY, idempotencyKey: `issue-${orderId}` },
    ]);
    expect(fake.calls.charge).toEqual([
      {
        billingKey: BILLING_KEY,
        customerKey: CUSTOMER_KEY,
        amount: YEARLY_PRICE,
        orderId,
        orderName: 'Trail Studio Plus 연 구독',
        idempotencyKey: `charge-${orderId}`,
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

  it('기간이 남은 CANCELED는 토스를 부르지 않고 ALREADY_SUBSCRIBED', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({
      code: BillingErrorCode.ALREADY_SUBSCRIBED,
    });
    expect(fake.calls.issue).toHaveLength(0);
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
    expect(fake.calls.issue).toHaveLength(0);
  });

  it('customerKey가 이 계정 것이 아니면 토스 호출 전에 403 CUSTOMER_KEY_MISMATCH', async () => {
    seedCustomer();

    const result = await confirmBilling(deps, USER_ID, { ...confirmBody(), customerKey: NEW_CUSTOMER_KEY });

    expect(result).toEqual({ status: 403, body: { code: BillingErrorCode.CUSTOMER_KEY_MISMATCH } });
    expect(fake.calls.issue).toHaveLength(0);
    expect(memory.payments).toHaveLength(0);
  });

  it('customerKey가 아직 없는 계정(prepare 전)도 CUSTOMER_KEY_MISMATCH', async () => {
    expect((await confirmBilling(deps, USER_ID, confirmBody())).status).toBe(403);
  });

  it('잘못된 본문은 400', async () => {
    seedCustomer();
    expect((await confirmBilling(deps, USER_ID, { ...confirmBody(), authKey: '' })).status).toBe(400);
    expect((await confirmBilling(deps, USER_ID, { authKey: AUTH_KEY, customerKey: CUSTOMER_KEY })).status).toBe(400);
  });

  it('서로 다른 authKey로 동시에 확정해도 한 번만 결제한다 (진행 중 결제는 UNKNOWN)', async () => {
    seedCustomer();

    let releaseCharge: () => void = () => undefined;
    const chargeGate = new Promise<void>((resolve) => {
      releaseCharge = resolve;
    });

    fake.script.charge = async (request) => {
      await chargeGate;

      return { ok: true, payment: donePayment(request.amount) };
    };

    const first = confirmBilling(deps, USER_ID, confirmBody(PlanInterval.MONTH, AUTH_KEY));
    const secondResult = await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR, OTHER_AUTH_KEY));

    releaseCharge();

    const firstResult = await first;

    expect(firstResult.status).toBe(200);
    expect(secondResult).toEqual({ status: 500, body: { code: BillingErrorCode.UNKNOWN } });
    expect(fake.calls.issue.map((request) => request.authKey)).toEqual([AUTH_KEY]);
    expect(fake.calls.charge).toHaveLength(1);
    expect(memory.payments).toHaveLength(1);
  });

  it('첫 확정이 끝난 직후 다른 authKey로 확정하면 ALREADY_SUBSCRIBED (청구 없음)', async () => {
    seedCustomer();

    expect((await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.MONTH, AUTH_KEY))).status).toBe(200);
    expect(await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR, OTHER_AUTH_KEY))).toEqual({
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
        secondResult = await confirmBilling(deps, USER_ID, confirmBody(PlanInterval.YEAR, OTHER_AUTH_KEY));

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
    expect(fake.calls.issue).toHaveLength(0);
  });

  it('결제 실패가 확정되면 FAILED, 방금 발급한 빌링키를 지우고 구독을 만들지 않는다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 403 });

    const result = await confirmBilling(deps, USER_ID, confirmBody());

    expect(result).toEqual({ status: 402, body: { code: BillingErrorCode.CARD_REJECTED } });
    expect(fake.calls.remove).toEqual([BILLING_KEY]);
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    expect(memory.subscriptions.has(USER_ID)).toBe(false);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
    expect(memory.payments[0]?.settlement?.failureCode).toBe('REJECT_CARD_COMPANY');
    expect(logs).toContainEqual({ event: 'confirm_charge_failed', code: 'REJECT_CARD_COMPANY' });
  });

  it('실패 뒤 같은 날 다시 시도하면 다음 시도 번호로 주문한다', async () => {
    seedCustomer();
    fake.script.charge = () => ({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 403 });
    await confirmBilling(deps, USER_ID, confirmBody());
    fake.script.charge = (request) => ({ ok: true, payment: donePayment(request.amount) });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).status).toBe(200);
    expect(fake.calls.charge.map((request) => request.orderId.slice(-2))).toEqual(['_0', '_1']);
  });

  it('같은 날 시도 번호 0–9를 다 쓰면 토스 호출 없이 PAYMENT_FAILED', async () => {
    seedCustomer();
    seedSettledOrders(TODAY_PREFIX, 10, PaymentKind.FIRST);

    expect(await confirmBilling(deps, USER_ID, confirmBody())).toEqual({
      status: 402,
      body: { code: BillingErrorCode.PAYMENT_FAILED },
    });
    expect(fake.calls.issue).toHaveLength(0);
    expect(logs).toContainEqual({ event: 'confirm_claim_rejected', code: PaymentClaimResult.ATTEMPTS_EXHAUSTED });
  });

  it('결제 실패 시 남아 있던 이전 빌링키는 되돌린다', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    fake.script.charge = () => ({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 403 });

    await confirmBilling(deps, USER_ID, confirmBody());

    expect(memory.customers.get(USER_ID)?.billingKey).toBe(OLD_BILLING_KEY);
  });

  it('성공하면 끝난 이전 구독의 빌링키를 토스에서 지우고 기존 행을 기대 버전으로 덮어쓴다', async () => {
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

  it('빌링키 발급 실패는 청구 없이 FAILED로 닫는다', async () => {
    seedCustomer();
    fake.script.issue = () => ({ ok: false, code: 'INVALID_AUTH_KEY', httpStatus: 400 });

    expect((await confirmBilling(deps, USER_ID, confirmBody())).body).toEqual({ code: BillingErrorCode.PAYMENT_FAILED });
    expect(fake.calls.charge).toHaveLength(0);
    expect(memory.payments[0]?.status).toBe(PaymentStatus.FAILED);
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

  it('발급 직후 DB 예외(청구 전)면 새 빌링키를 토스에서 지우고 결제를 FAILED로 닫는다', async () => {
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

  it('실패 확정 뒤 DB 예외면 새 빌링키를 토스에서 지우고 저장값도 이전 키로 되돌린다', async () => {
    seedCustomer(OLD_BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 40 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.CANCELED });
    fake.script.charge = () => ({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 403 });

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

    for (const secret of [AUTH_KEY, BILLING_KEY, CUSTOMER_KEY, USER_ID, TODAY_PREFIX, 'fake_mismatch_payment_key']) {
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
    const orderId = 'rl_7d1f6c1e0d1f4a359a516a3a3c2b9f10_20261203_0';

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ claimed: 1, charged: 1, failed: 0, needsReview: 0 });
    expect(fake.calls.charge).toEqual([
      {
        billingKey: BILLING_KEY,
        customerKey: CUSTOMER_KEY,
        amount: MONTHLY_PRICE,
        orderId,
        orderName: 'Trail Studio Plus 월 구독',
        idempotencyKey: `charge-${orderId}`,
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
    fake.script.charge = () => ({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 403 });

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
      fake.script.charge = () => ({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 403 });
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

  it('토스 키가 없으면 아무것도 하지 않고 503', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(dueMonthly());

    expect((await runRenewal(buildDeps({ isTossConfigured: false }))).status).toBe(503);
    expect(subscriptionOf()?.state.cycleIndex).toBe(0);
  });
});

describe('billing-webhook', () => {
  const sign = (payload: string, time: string): string =>
    createHmac('sha256', WEBHOOK_KEY).update(`${payload}:${time}`).digest('base64');
  const time = new Date(NOW_MS).toISOString();
  const send = (payload: string, signature: string = `v1:${sign(payload, time)}`) =>
    handleTossWebhook(deps, { payload, signatureHeader: signature, transmissionTime: time, securityKey: WEBHOOK_KEY });
  const deletedEvent = (billingKey: string) => JSON.stringify({ eventType: 'BILLING_DELETED', data: { billingKey } });

  it('BILLING_DELETED: 기간이 남은 구독은 CANCELED·다음 청구 없음, 빌링키를 지운다', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription(createInitialState(NOW_MS - DAY_MS, PlanInterval.MONTH));

    expect(await send(deletedEvent(BILLING_KEY))).toEqual({ status: 200, body: { ok: true } });
    expect(subscriptionOf()?.state).toMatchObject({
      status: SubscriptionStatus.CANCELED,
      nextChargeAt: null,
    });
    expect(memory.customers.get(USER_ID)?.billingKey).toBeNull();
    expect(fake.calls.remove).toHaveLength(0);
  });

  it('기간이 끝난 PAST_DUE는 EXPIRED', async () => {
    seedCustomer(BILLING_KEY);
    seedSubscription({ ...createInitialState(NOW_MS - 32 * DAY_MS, PlanInterval.MONTH), status: SubscriptionStatus.PAST_DUE });

    await send(deletedEvent(BILLING_KEY));
    expect(subscriptionOf()?.state.status).toBe(SubscriptionStatus.EXPIRED);
  });

  it('그 계정에 결과 확인 전 결제가 있으면 500 (토스가 다시 보낸다), 상태를 바꾸지 않는다', async () => {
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

    const result = await send(deletedEvent(BILLING_KEY), 'v1:AAAA');

    expect(result).toEqual({ status: 401, body: { code: BillingErrorCode.UNAUTHORIZED } });
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
  });

  it('서명 검증은 원문 문자열로 한다 (공백이 다른 같은 JSON은 거부)', async () => {
    seedCustomer(BILLING_KEY);

    const payload = deletedEvent(BILLING_KEY);
    const reformatted = JSON.stringify(JSON.parse(payload), null, 2);

    expect((await send(reformatted, `v1:${sign(payload, time)}`)).status).toBe(401);
  });

  it('모르는 이벤트·모르는 빌링키·빌링키 없음은 200으로 무시한다', async () => {
    seedCustomer(BILLING_KEY);

    expect((await send(JSON.stringify({ eventType: 'PAYMENT_STATUS_CHANGED', data: {} }))).status).toBe(200);
    expect((await send(deletedEvent('unknown_key'))).status).toBe(200);
    expect((await send(JSON.stringify({ eventType: 'BILLING_DELETED' }))).status).toBe(200);
    expect(memory.customers.get(USER_ID)?.billingKey).toBe(BILLING_KEY);
  });

  it('서명은 맞지만 JSON이 아니면 400', async () => {
    expect((await send('not-json')).status).toBe(400);
  });
});
