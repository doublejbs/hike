import { computePeriodEnd, computePeriodStart } from './BillingPeriod.ts';
import type { PlanInterval } from './PlanInterval.ts';
import { RenewalAction } from './RenewalAction.ts';
import { SubscriptionStatus } from './SubscriptionStatus.ts';

/** 갱신 재시도 횟수 상한: 첫 갱신 실패 뒤 3번 더 시도 (총 4번), 4번째 실패에 EXPIRED */
export const MAX_RETRY = 3;
/** 실패 뒤 다음 청구까지 */
export const RETRY_DELAY_MS = 24 * 60 * 60 * 1000;
/**
 * 운영자 설정 오류(포트원 UNAUTHORIZED·FORBIDDEN·CHANNEL_NOT_FOUND)로 청구하지 못했을 때 다음 청구까지.
 * 매시간 다시 시도하면 주기마다 10개뿐인 주문번호 시도 번호를 금방 다 써 버리므로(소진되면 고객 실패로 센다) 간격을 둔다.
 */
export const PROVIDER_CONFIG_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;
/**
 * ACTIVE 유예: 기간 끝 + 3시간. 크론이 매시간 돌아 갱신 청구가 반영될 여유를 둔다(기간 끝 직후 정상 구독자가 잠기지 않게).
 * 클라이언트 src/shared/billing/Entitlement.ts·SQL ridgeline_is_subscriber와 같아야 한다 (BillingParity 테스트).
 */
export const ACTIVE_RENEWAL_GRACE_MS = 3 * 60 * 60 * 1000;
/**
 * PAST_DUE 유예: 기간 끝 + 4일. 하루 간격 재시도 3회(마지막은 기간 끝 + 3일)가 모두 유예 안에서 끝나게 한다.
 * 클라이언트 Entitlement·SQL ridgeline_is_subscriber와 같아야 한다.
 */
export const PAST_DUE_GRACE_MS = 4 * 24 * 60 * 60 * 1000;

/**
 * 갱신 판정에 쓰는 구독 상태 (public.subscriptions 한 행).
 * 시각은 모두 epoch 밀리초(number)로 통일한다 — DB timestamptz는 호출자가 Date.parse로 바꿔 넣고, 쓸 때 new Date(ms).toISOString()으로 되돌린다.
 */
export interface RenewalState {
  status: SubscriptionStatus;
  planInterval: PlanInterval;
  /** 첫 결제 시각 (기간 계산 기준) */
  anchorAt: number;
  /** 현재 주기 번호 (0이 첫 주기) */
  cycleIndex: number;
  currentPeriodStart: number;
  currentPeriodEnd: number;
  /** 다음 청구 시각. 청구하지 않으면 null */
  nextChargeAt: number | null;
  /** 연속 갱신 실패 횟수 */
  retryCount: number;
}

/** 상태 변경 결과 */
export interface RenewalOutcome {
  state: RenewalState;
  /** 저장된 빌링키를 포트원에서 지우고(DELETE /billing-keys/{billingKey}) DB에서도 지워야 하는지 */
  shouldDeleteBillingKey: boolean;
}

/** 첫 결제가 성공했을 때의 구독 상태: ACTIVE, 첫 주기, 다음 청구 = 첫 주기 끝 */
export const createInitialState = (anchorMs: number, interval: PlanInterval): RenewalState => {
  const anchor = new Date(anchorMs);
  const periodEnd = computePeriodEnd(anchor, interval, 0).getTime();

  return {
    status: SubscriptionStatus.ACTIVE,
    planInterval: interval,
    anchorAt: anchorMs,
    cycleIndex: 0,
    currentPeriodStart: anchorMs,
    currentPeriodEnd: periodEnd,
    nextChargeAt: periodEnd,
    retryCount: 0,
  };
};

/**
 * 스케줄러가 이 구독에 할 일.
 * CANCELED이고 기간 끝남(now >= 끝) → EXPIRE, ACTIVE·PAST_DUE이고 nextChargeAt <= now → CHARGE, 그 밖 → SKIP.
 */
export const decideRenewal = (state: RenewalState, nowMs: number): RenewalAction => {
  if (state.status === SubscriptionStatus.CANCELED) {
    return nowMs >= state.currentPeriodEnd ? RenewalAction.EXPIRE : RenewalAction.SKIP;
  }

  const isChargeable =
    state.status === SubscriptionStatus.ACTIVE || state.status === SubscriptionStatus.PAST_DUE;

  if (isChargeable && state.nextChargeAt !== null && state.nextChargeAt <= nowMs) {
    return RenewalAction.CHARGE;
  }

  return RenewalAction.SKIP;
};

/**
 * 갱신 청구 성공: ACTIVE, 다음 주기로(anchor 기준 기간 계산), 재시도 횟수 0, 다음 청구 = 새 기간 끝.
 * 크론이 오래 멈췄다 재개되어 밀린 주기가 있어도 연달아 청구하지 않는다: 새 기간 끝이 nowMs보다 뒤가 될 때까지
 * 주기 번호를 넘긴다(밀린 주기는 청구 없이 건너뛰고, 이번 한 번의 청구로 now를 포함하는 주기를 연다).
 */
export const applyChargeSuccess = (state: RenewalState, nowMs: number): RenewalState => {
  if (!Number.isFinite(nowMs)) {
    throw new RangeError('현재 시각이 올바르지 않습니다.');
  }

  const anchor = new Date(state.anchorAt);
  let cycleIndex = state.cycleIndex + 1;

  while (computePeriodEnd(anchor, state.planInterval, cycleIndex).getTime() <= nowMs) {
    cycleIndex += 1;
  }

  const periodEnd = computePeriodEnd(anchor, state.planInterval, cycleIndex).getTime();

  return {
    ...state,
    status: SubscriptionStatus.ACTIVE,
    cycleIndex,
    currentPeriodStart: computePeriodStart(anchor, state.planInterval, cycleIndex).getTime(),
    currentPeriodEnd: periodEnd,
    nextChargeAt: periodEnd,
    retryCount: 0,
  };
};

/**
 * 갱신 청구 실패: 재시도 횟수 +1. MAX_RETRY를 넘으면(4번째 실패) EXPIRED·청구 없음·빌링키 삭제,
 * 아니면 PAST_DUE·24시간 뒤 다시 청구. 주기는 넘기지 않는다.
 */
export const applyChargeFailure = (state: RenewalState, nowMs: number): RenewalOutcome => {
  const retryCount = state.retryCount + 1;

  if (retryCount > MAX_RETRY) {
    return {
      state: { ...state, status: SubscriptionStatus.EXPIRED, nextChargeAt: null, retryCount },
      shouldDeleteBillingKey: true,
    };
  }

  return {
    state: {
      ...state,
      status: SubscriptionStatus.PAST_DUE,
      nextChargeAt: nowMs + RETRY_DELAY_MS,
      retryCount,
    },
    shouldDeleteBillingKey: false,
  };
};

/**
 * 운영자 설정 오류로 청구하지 못함: 상태·재시도 횟수·주기는 그대로 두고 다음 청구 시각만 PROVIDER_CONFIG_RETRY_DELAY_MS 뒤로 미룬다
 * (고객 결제 실패로 세지 않는다).
 */
export const applyChargeDeferral = (state: RenewalState, nowMs: number): RenewalState => ({
  ...state,
  nextChargeAt: nowMs + PROVIDER_CONFIG_RETRY_DELAY_MS,
});

/** 해지 예약 구독의 기간 종료(RenewalAction.EXPIRE): EXPIRED·청구 없음·빌링키 삭제 */
export const applyExpiration = (state: RenewalState): RenewalOutcome => ({
  state: { ...state, status: SubscriptionStatus.EXPIRED, nextChargeAt: null },
  shouldDeleteBillingKey: true,
});

/**
 * 갱신 결제(PENDING)가 이미 구독에 반영됐는지: 구독의 청구 시각이 그 결제가 만들어진 시각보다 뒤인지.
 * 근거: 갱신 점유는 청구 시각 <= DB now()인 행만 고르고 결제 행은 그 뒤 DB now()에 만들어지므로, 반영 전에는
 * 청구 시각 <= 결제 생성 시각이다. 성공 반영은 청구 시각을 다음 주기 끝(최소 한 달 뒤)으로, 실패 반영은 24시간 뒤로
 * 옮기므로 반영 뒤에는 결제 생성 시각보다 뒤가 된다. 그 사이 다른 쓰기는 점유·PENDING 때문에 일어나지 않는다.
 * 청구 시각이 없으면(해지·만료) 판단하지 않는다(false).
 */
export const isRenewalPaymentApplied = (state: RenewalState, paymentCreatedAt: number): boolean =>
  state.nextChargeAt !== null && state.nextChargeAt > paymentCreatedAt;

/**
 * 구독자인지 (기능 잠금 판정). 클라이언트 resolveEntitlement·SQL ridgeline_is_subscriber와 같은 규칙:
 * ACTIVE는 now < 기간 끝 + 3시간, CANCELED는 now < 기간 끝(유예 없음), PAST_DUE는 now < 기간 끝 + 4일. 경계(now == 끝)는 구독자가 아니다.
 */
export const isSubscriberState = (state: RenewalState | null, nowMs: number): boolean => {
  if (state === null) {
    return false;
  }

  if (state.status === SubscriptionStatus.ACTIVE) {
    return nowMs < state.currentPeriodEnd + ACTIVE_RENEWAL_GRACE_MS;
  }

  if (state.status === SubscriptionStatus.CANCELED) {
    return nowMs < state.currentPeriodEnd;
  }

  if (state.status === SubscriptionStatus.PAST_DUE) {
    return nowMs < state.currentPeriodEnd + PAST_DUE_GRACE_MS;
  }

  return false;
};

/**
 * 새 구독을 시작할 수 있는지 (billing-prepare·billing-confirm의 이중 결제 방지). 구독자 판정(유예)이 아니라 행 상태로 정한다:
 * 구독 없음·EXPIRED·기간이 끝난 CANCELED만 허용. ACTIVE·PAST_DUE는 유예가 지났어도 청구 대상이므로 거부(먼저 해지),
 * 기간이 남은 CANCELED도 거부. SQL ridgeline_billing_claim_first_payment가 같은 규칙을 잠금 안에서 다시 확인한다.
 */
export const canStartSubscription = (state: RenewalState | null, nowMs: number): boolean => {
  if (state === null || state.status === SubscriptionStatus.EXPIRED) {
    return true;
  }

  return state.status === SubscriptionStatus.CANCELED && nowMs >= state.currentPeriodEnd;
};
