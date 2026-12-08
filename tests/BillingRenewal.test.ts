import { describe, expect, it } from 'vitest';
import {
  ACTIVE_RENEWAL_GRACE_MS as CLIENT_ACTIVE_GRACE_MS,
  PAST_DUE_GRACE_MS as CLIENT_PAST_DUE_GRACE_MS,
  canStartSubscription as canClientStartSubscription,
  resolveEntitlement,
} from '@shared/billing/Entitlement';
import { PlanInterval as ClientPlanInterval } from '@shared/billing/PlanInterval';
import type { SubscriptionStatus as ClientStatus } from '@shared/billing/SubscriptionStatus';
import { computePeriodEnd } from '../supabase/functions/_shared/BillingPeriod.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import type { RenewalState } from '../supabase/functions/_shared/RenewalDecision.ts';
import {
  ACTIVE_RENEWAL_GRACE_MS,
  MAX_RETRY,
  PAST_DUE_GRACE_MS,
  RETRY_DELAY_MS,
  applyChargeFailure,
  applyChargeSuccess,
  applyExpiration,
  canStartSubscription,
  createInitialState,
  decideRenewal,
  isRenewalPaymentApplied,
  isSubscriberState,
} from '../supabase/functions/_shared/RenewalDecision.ts';
import { RenewalAction } from '../supabase/functions/_shared/RenewalAction.ts';
import { SubscriptionStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';

const HOUR_MS = 60 * 60 * 1000;
const ANCHOR_MS = Date.parse('2026-01-31T00:00:00Z');

const createState = (overrides: Partial<RenewalState> = {}): RenewalState => ({
  ...createInitialState(ANCHOR_MS, PlanInterval.MONTH),
  ...overrides,
});

describe('createInitialState', () => {
  it('anchor 기준 첫 주기를 ACTIVE로 만든다', () => {
    const end = computePeriodEnd(new Date(ANCHOR_MS), PlanInterval.MONTH, 0).getTime();

    expect(createInitialState(ANCHOR_MS, PlanInterval.MONTH)).toEqual({
      status: SubscriptionStatus.ACTIVE,
      planInterval: PlanInterval.MONTH,
      anchorAt: ANCHOR_MS,
      cycleIndex: 0,
      currentPeriodStart: ANCHOR_MS,
      currentPeriodEnd: end,
      nextChargeAt: end,
      retryCount: 0,
    });
  });
});

describe('decideRenewal', () => {
  const state = createState();
  const end = state.currentPeriodEnd;

  it('ACTIVE·PAST_DUE는 청구 시각이 되면 CHARGE, 그 전엔 SKIP', () => {
    expect(decideRenewal(state, end - 1)).toBe(RenewalAction.SKIP);
    expect(decideRenewal(state, end)).toBe(RenewalAction.CHARGE);
    expect(
      decideRenewal({ ...state, status: SubscriptionStatus.PAST_DUE, nextChargeAt: end + HOUR_MS }, end),
    ).toBe(RenewalAction.SKIP);
    expect(
      decideRenewal(
        { ...state, status: SubscriptionStatus.PAST_DUE, nextChargeAt: end + HOUR_MS },
        end + HOUR_MS,
      ),
    ).toBe(RenewalAction.CHARGE);
  });

  it('nextChargeAt이 null이면 SKIP', () => {
    expect(decideRenewal({ ...state, nextChargeAt: null }, end + HOUR_MS)).toBe(RenewalAction.SKIP);
  });

  it('CANCELED는 기간이 끝나면 EXPIRE, 그 전엔 SKIP (청구하지 않음)', () => {
    const canceled = { ...state, status: SubscriptionStatus.CANCELED };

    expect(decideRenewal(canceled, end - 1)).toBe(RenewalAction.SKIP);
    expect(decideRenewal(canceled, end)).toBe(RenewalAction.EXPIRE);
  });

  it('EXPIRED는 항상 SKIP', () => {
    expect(decideRenewal({ ...state, status: SubscriptionStatus.EXPIRED }, end + HOUR_MS)).toBe(
      RenewalAction.SKIP,
    );
  });
});

describe('applyChargeSuccess', () => {
  it('다음 주기로 넘기고 재시도 횟수를 0으로', () => {
    const state = createState({ status: SubscriptionStatus.PAST_DUE, retryCount: 2 });
    const next = applyChargeSuccess(state, state.currentPeriodEnd);
    const anchor = new Date(ANCHOR_MS);

    expect(next).toEqual({
      ...state,
      status: SubscriptionStatus.ACTIVE,
      cycleIndex: 1,
      currentPeriodStart: state.currentPeriodEnd,
      currentPeriodEnd: computePeriodEnd(anchor, PlanInterval.MONTH, 1).getTime(),
      nextChargeAt: computePeriodEnd(anchor, PlanInterval.MONTH, 1).getTime(),
      retryCount: 0,
    });
    // 1/31 anchor: 2/28 → 3/31 (말일 당김이 누적되지 않는다)
    expect(new Date(next.currentPeriodEnd).toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('입력 상태를 바꾸지 않는다', () => {
    const state = createState();
    const snapshot = { ...state };

    applyChargeSuccess(state, state.currentPeriodEnd);
    expect(state).toEqual(snapshot);
  });

  it('재시도 중(PAST_DUE) 성공해도 기간은 anchor 기준 다음 주기다 (now가 그 주기 안이면 건너뛰지 않는다)', () => {
    const state = createState({ status: SubscriptionStatus.PAST_DUE, retryCount: 2 });
    const next = applyChargeSuccess(state, state.currentPeriodEnd + 2 * 24 * HOUR_MS);

    expect(next.cycleIndex).toBe(1);
  });

  it('크론이 오래 멈췄다 재개되면 밀린 주기를 건너뛰고 now를 포함하는 주기 하나만 연다', () => {
    const state = createState();
    const anchor = new Date(ANCHOR_MS);
    // 첫 주기 끝(2/28) 뒤로 석 달 넘게 멈춤: 2026-06-15
    const now = Date.parse('2026-06-15T00:00:00Z');
    const next = applyChargeSuccess(state, now);

    // 주기 4 = 5/31 – 6/30
    expect(next.cycleIndex).toBe(4);
    expect(next.currentPeriodStart).toBe(computePeriodEnd(anchor, PlanInterval.MONTH, 3).getTime());
    expect(new Date(next.currentPeriodStart).toISOString()).toBe('2026-05-31T00:00:00.000Z');
    expect(new Date(next.currentPeriodEnd).toISOString()).toBe('2026-06-30T00:00:00.000Z');
    expect(next.currentPeriodEnd).toBeGreaterThan(now);
    expect(next.currentPeriodStart).toBeLessThanOrEqual(now);
    expect(next.nextChargeAt).toBe(next.currentPeriodEnd);
    // 다음 판정은 새 기간 끝까지 청구하지 않는다 (연달아 청구하지 않음)
    expect(decideRenewal(next, now)).toBe(RenewalAction.SKIP);
  });

  it('now가 새 기간 끝과 정확히 같으면 그 주기도 건너뛴다 (끝은 now보다 뒤여야 한다)', () => {
    const state = createState();
    const anchor = new Date(ANCHOR_MS);
    const endOfCycle1 = computePeriodEnd(anchor, PlanInterval.MONTH, 1).getTime();
    const next = applyChargeSuccess(state, endOfCycle1);

    expect(next.cycleIndex).toBe(2);
    expect(next.currentPeriodEnd).toBeGreaterThan(endOfCycle1);
  });

  it('연 구독도 밀린 해를 건너뛴다', () => {
    const state = createState({ ...createInitialState(ANCHOR_MS, PlanInterval.YEAR) });
    const next = applyChargeSuccess(state, Date.parse('2029-03-01T00:00:00Z'));

    expect(next.cycleIndex).toBe(3);
    expect(new Date(next.currentPeriodEnd).toISOString()).toBe('2030-01-31T00:00:00.000Z');
  });

  it('잘못된 now는 던진다', () => {
    expect(() => applyChargeSuccess(createState(), Number.NaN)).toThrow(RangeError);
  });
});

describe('applyChargeFailure', () => {
  it('실패마다 PAST_DUE·24시간 뒤 재시도, 4번째 실패에 EXPIRED·빌링키 삭제', () => {
    let state = createState();
    let now = state.currentPeriodEnd;

    expect(MAX_RETRY).toBe(3);
    expect(RETRY_DELAY_MS).toBe(24 * HOUR_MS);

    for (let failure = 1; failure <= MAX_RETRY; failure += 1) {
      const outcome = applyChargeFailure(state, now);

      expect(outcome.shouldDeleteBillingKey).toBe(false);
      expect(outcome.state.status).toBe(SubscriptionStatus.PAST_DUE);
      expect(outcome.state.retryCount).toBe(failure);
      expect(outcome.state.nextChargeAt).toBe(now + RETRY_DELAY_MS);
      expect(outcome.state.cycleIndex).toBe(0);
      expect(decideRenewal(outcome.state, now + RETRY_DELAY_MS)).toBe(RenewalAction.CHARGE);
      state = outcome.state;
      now += RETRY_DELAY_MS;
    }

    const last = applyChargeFailure(state, now);

    expect(last.shouldDeleteBillingKey).toBe(true);
    expect(last.state.status).toBe(SubscriptionStatus.EXPIRED);
    expect(last.state.nextChargeAt).toBeNull();
    expect(last.state.retryCount).toBe(MAX_RETRY + 1);
    // 마지막(4번째) 실패는 기간 끝 + 3일 — PAST_DUE 유예(4일) 안에서 끝난다
    expect(now).toBe(state.currentPeriodEnd + MAX_RETRY * RETRY_DELAY_MS);
    expect(now).toBeLessThan(state.currentPeriodEnd + PAST_DUE_GRACE_MS);
  });
});

describe('applyExpiration', () => {
  it('EXPIRED·청구 없음·빌링키 삭제', () => {
    const outcome = applyExpiration(createState({ status: SubscriptionStatus.CANCELED }));

    expect(outcome.state.status).toBe(SubscriptionStatus.EXPIRED);
    expect(outcome.state.nextChargeAt).toBeNull();
    expect(outcome.shouldDeleteBillingKey).toBe(true);
  });
});

describe('isSubscriberState', () => {
  it('구독 없음은 false', () => {
    expect(isSubscriberState(null, ANCHOR_MS)).toBe(false);
  });

  it('유예: ACTIVE는 기간 끝 + 3시간, CANCELED는 없음, PAST_DUE는 기간 끝 + 4일', () => {
    expect(ACTIVE_RENEWAL_GRACE_MS).toBe(3 * HOUR_MS);
    expect(PAST_DUE_GRACE_MS).toBe(4 * 24 * HOUR_MS);

    const base = createState();
    const end = base.currentPeriodEnd;
    const active = { ...base, status: SubscriptionStatus.ACTIVE };
    const canceled = { ...base, status: SubscriptionStatus.CANCELED };
    const pastDue = { ...base, status: SubscriptionStatus.PAST_DUE };

    expect(isSubscriberState(active, end + ACTIVE_RENEWAL_GRACE_MS - 1)).toBe(true);
    expect(isSubscriberState(active, end + ACTIVE_RENEWAL_GRACE_MS)).toBe(false);
    expect(isSubscriberState(canceled, end - 1)).toBe(true);
    expect(isSubscriberState(canceled, end)).toBe(false);
    expect(isSubscriberState(pastDue, end + PAST_DUE_GRACE_MS - 1)).toBe(true);
    expect(isSubscriberState(pastDue, end + PAST_DUE_GRACE_MS)).toBe(false);
    expect(isSubscriberState({ ...base, status: SubscriptionStatus.EXPIRED }, ANCHOR_MS)).toBe(false);
  });

  it('클라이언트 resolveEntitlement·canStartSubscription과 같은 규칙·상수다', () => {
    expect(ACTIVE_RENEWAL_GRACE_MS).toBe(CLIENT_ACTIVE_GRACE_MS);
    expect(PAST_DUE_GRACE_MS).toBe(CLIENT_PAST_DUE_GRACE_MS);

    const base = createState();
    const end = base.currentPeriodEnd;
    const times = [
      ANCHOR_MS,
      end - 1,
      end,
      end + 1,
      end + ACTIVE_RENEWAL_GRACE_MS - 1,
      end + ACTIVE_RENEWAL_GRACE_MS,
      end + PAST_DUE_GRACE_MS - 1,
      end + PAST_DUE_GRACE_MS,
      end + PAST_DUE_GRACE_MS + 1,
    ];

    for (const status of Object.values(SubscriptionStatus)) {
      for (const now of times) {
        const state = { ...base, status };
        const clientStatus = status as string as ClientStatus;
        const clientSubscription = {
          planInterval: ClientPlanInterval.MONTH,
          status: clientStatus,
          currentPeriodStart: new Date(base.currentPeriodStart).toISOString(),
          currentPeriodEnd: new Date(end).toISOString(),
          nextChargeAt: null,
          cardIssuerCode: null,
          cardNumberMasked: null,
        };
        const label = `${status} @ ${now - end}`;

        expect(isSubscriberState(state, now), label).toBe(resolveEntitlement(clientSubscription, now, false).isSubscriber);
        expect(canStartSubscription(state, now), label).toBe(canClientStartSubscription(clientSubscription, now));
      }
    }
  });
});

describe('canStartSubscription', () => {
  it('구독 없음·EXPIRED·기간이 끝난 CANCELED만 새 구독을 시작할 수 있다', () => {
    const base = createState();
    const end = base.currentPeriodEnd;

    expect(canStartSubscription(null, ANCHOR_MS)).toBe(true);
    expect(canStartSubscription({ ...base, status: SubscriptionStatus.EXPIRED }, ANCHOR_MS)).toBe(true);
    expect(canStartSubscription({ ...base, status: SubscriptionStatus.CANCELED }, end - 1)).toBe(false);
    expect(canStartSubscription({ ...base, status: SubscriptionStatus.CANCELED }, end)).toBe(true);
  });

  it('ACTIVE·PAST_DUE는 유예가 지나도 시작할 수 없다 (먼저 해지·만료)', () => {
    const base = createState();
    const farFuture = base.currentPeriodEnd + 10 * PAST_DUE_GRACE_MS;

    for (const status of [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]) {
      expect(canStartSubscription({ ...base, status }, ANCHOR_MS)).toBe(false);
      expect(canStartSubscription({ ...base, status }, farFuture)).toBe(false);
    }
  });
});

describe('isRenewalPaymentApplied', () => {
  it('청구 시각이 결제 생성 뒤로 넘어가 있으면(성공·실패 반영 후) 이미 반영된 결제다', () => {
    const due = createState();
    const createdAt = (due.nextChargeAt ?? 0) + 1000;

    // 점유·선점 시점: 청구 시각 <= 결제 생성 시각
    expect(isRenewalPaymentApplied(due, createdAt)).toBe(false);
    // 성공 반영 뒤: 다음 주기 끝
    expect(isRenewalPaymentApplied(applyChargeSuccess(due, createdAt + 1000), createdAt)).toBe(true);
    // 실패 반영 뒤: 24시간 뒤 재시도
    expect(isRenewalPaymentApplied(applyChargeFailure(due, createdAt + 1000).state, createdAt)).toBe(true);
  });

  it('청구 시각이 없으면(해지·만료) 반영 여부를 판단하지 않는다', () => {
    expect(isRenewalPaymentApplied({ ...createState(), nextChargeAt: null }, ANCHOR_MS)).toBe(false);
  });
});
