import { PaidFeature } from './PaidFeature';
import type { Subscription } from './Subscription';
import { SubscriptionStatus } from './SubscriptionStatus';

/** 무료 계정이 서버에 저장할 수 있는 계획 수 */
export const FREE_PLAN_LIMIT = 3;
/** 구독자의 계획 수 한도 (기존 한도) */
export const SUBSCRIBER_PLAN_LIMIT = 200;
/**
 * ACTIVE 유예: 기간 끝 + 3시간. 갱신 청구(매시간 크론)가 처리될 여유 — 기간 끝 직후 정상 구독자가 잠기지 않게.
 * 서버 isSubscriberState·SQL ridgeline_is_subscriber와 같아야 한다 (패리티 테스트).
 */
export const ACTIVE_RENEWAL_GRACE_MS = 3 * 60 * 60 * 1000;
/** PAST_DUE 유예: 기간 끝 + 4일 (하루 간격 재시도 3회가 모두 유예 안에서 끝나게). 서버와 같아야 한다 */
export const PAST_DUE_GRACE_MS = 4 * 24 * 60 * 60 * 1000;

/** 계정이 쓸 수 있는 범위 */
export interface Entitlement {
  isSubscriber: boolean;
  planLimit: number;
  /** 구독 혜택이 끝나는 시각(ms, 이 시각부터 무료). 무료면 null */
  accessUntilMs: number | null;
  /** 베타 기간 전체 개방 중인지 (F14-B). 열려 있으면 구독 없이도 모든 유료 기능·구독자 한도 */
  isBetaOpen: boolean;
}

/** 무료 계정(구독 없음·만료·미로드·읽기 실패)의 범위. 베타도 닫힘으로 본다 */
export const FREE_ENTITLEMENT: Entitlement = {
  isSubscriber: false,
  planLimit: FREE_PLAN_LIMIT,
  accessUntilMs: null,
  isBetaOpen: false,
};

/** 구독 혜택이 없는 계정의 범위: 베타가 열려 있으면 구독자 한도, 아니면 무료 */
const resolveUnsubscribed = (isBetaOpen: boolean): Entitlement =>
  isBetaOpen ? { ...FREE_ENTITLEMENT, planLimit: SUBSCRIBER_PLAN_LIMIT, isBetaOpen: true } : FREE_ENTITLEMENT;

const PAID_FEATURES = new Set<string>(Object.values(PaidFeature));

/** 상태별 혜택 끝 시각. 혜택이 없는 상태면 null */
const resolveAccessUntil = (status: SubscriptionStatus, periodEndMs: number): number | null => {
  switch (status) {
    case SubscriptionStatus.ACTIVE:
      return periodEndMs + ACTIVE_RENEWAL_GRACE_MS;
    case SubscriptionStatus.CANCELED:
      return periodEndMs;
    case SubscriptionStatus.PAST_DUE:
      return periodEndMs + PAST_DUE_GRACE_MS;
    default:
      return null;
  }
};

/** 기간 끝(ms). 해석할 수 없으면 null */
const readPeriodEndMs = (subscription: Subscription): number | null => {
  const periodEndMs = Date.parse(subscription.currentPeriodEnd);

  return Number.isFinite(periodEndMs) ? periodEndMs : null;
};

/**
 * 구독자 판정: ACTIVE는 now < 기간 끝 + 3시간, CANCELED는 now < 기간 끝, PAST_DUE는 now < 기간 끝 + 4일.
 * 그 밖(구독 없음·EXPIRED·기간 지남·기간 끝을 해석할 수 없음)은 무료. 경계(now == 혜택 끝)는 무료.
 * 베타가 열려 있으면(F14-B) 한도는 구독자 한도로 두되, isSubscriber·accessUntilMs는 실제 구독 행 기준 그대로다.
 */
export const resolveEntitlement = (
  subscription: Subscription | null,
  nowMs: number,
  isBetaOpen: boolean,
): Entitlement => {
  if (subscription === null) {
    return resolveUnsubscribed(isBetaOpen);
  }

  const periodEndMs = readPeriodEndMs(subscription);

  if (periodEndMs === null) {
    return resolveUnsubscribed(isBetaOpen);
  }

  const accessUntilMs = resolveAccessUntil(subscription.status, periodEndMs);

  if (accessUntilMs === null || nowMs >= accessUntilMs) {
    return resolveUnsubscribed(isBetaOpen);
  }

  return { isSubscriber: true, planLimit: SUBSCRIBER_PLAN_LIMIT, accessUntilMs, isBetaOpen };
};

/** 유료 기능을 쓸 수 있는지. 구독자이거나 베타 개방 중이면 모든 유료 기능을 쓸 수 있다 */
export const canUseFeature = (entitlement: Entitlement, feature: PaidFeature): boolean =>
  (entitlement.isSubscriber || entitlement.isBetaOpen) && PAID_FEATURES.has(feature);

/** 기간이 남은 CANCELED인지 */
const isCanceledInPeriod = (subscription: Subscription, nowMs: number): boolean => {
  const periodEndMs = readPeriodEndMs(subscription);

  return subscription.status === SubscriptionStatus.CANCELED && periodEndMs !== null && nowMs < periodEndMs;
};

/**
 * 새 구독을 시작할 수 있는지 (구독자 판정이 아니라 행 상태로 정한다 — 서버 billing-prepare·confirm과 같은 조건).
 * 구독 없음·EXPIRED·기간이 끝난 CANCELED만 true. ACTIVE·PAST_DUE는 유예가 지나도 청구 대상이므로 false(먼저 해지).
 */
export const canStartSubscription = (subscription: Subscription | null, nowMs: number): boolean => {
  if (subscription === null || subscription.status === SubscriptionStatus.EXPIRED) {
    return true;
  }

  return subscription.status === SubscriptionStatus.CANCELED && !isCanceledInPeriod(subscription, nowMs);
};

/** 해지할 수 있는지: ACTIVE·PAST_DUE면 유예와 관계없이 true */
export const canCancelSubscription = (subscription: Subscription | null): boolean =>
  subscription?.status === SubscriptionStatus.ACTIVE || subscription?.status === SubscriptionStatus.PAST_DUE;

/** 해지를 취소(재개)할 수 있는지: 기간이 남은 CANCELED */
export const canResumeSubscription = (subscription: Subscription | null, nowMs: number): boolean =>
  subscription !== null && isCanceledInPeriod(subscription, nowMs);
