import { discardBillingKey, settleDone } from './BillingPaymentSteps.ts';
import type { RenewalCandidate } from './BillingStorePort.ts';
import type { RenewalContext } from './RenewalContext.ts';
import { applyChargeDeferral, applyChargeFailure, applyChargeSuccess, applyExpiration } from './RenewalDecision.ts';
import type { RenewalState } from './RenewalDecision.ts';
import { RenewalItemResult } from './RenewalItemResult.ts';
import { SubscriptionWriteMode } from './SubscriptionWriteMode.ts';
import { SubscriptionWriteResult } from './SubscriptionWriteResult.ts';
import type { ProviderPayment } from './PortOneApiClient.ts';

/** 점유한 구독에 새 상태를 쓴다 (점유 토큰·version이 그대로일 때만). 못 쓰면 false — 점유를 잃었다 */
const writeLeased = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
  state: RenewalState,
  payment: ProviderPayment | null,
): Promise<boolean> => {
  const { subscription } = candidate;
  const result = await context.deps.store.writeSubscription({
    content: {
      userId: subscription.userId,
      state,
      // null이면 DB가 기존 카드 값을 유지한다
      cardIssuerCode: payment?.cardIssuerCode ?? null,
      cardNumberMasked: payment?.cardNumberMasked ?? null,
    },
    expectedVersion: subscription.version,
    mode: SubscriptionWriteMode.RENEWAL_LEASE,
    lease: candidate.lease,
  });

  if (result !== SubscriptionWriteResult.APPLIED) {
    context.deps.log('renewal_lease_lost');

    return false;
  }

  return true;
};

/** 점유를 풀고 건너뛴다 */
export const releaseCandidate = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
): Promise<RenewalItemResult> => {
  await context.deps.store.releaseRenewal(candidate.subscription.userId, candidate.lease);

  return RenewalItemResult.SKIPPED;
};

/** 승인된 청구로 다음 주기로 넘긴다 (applyChargeSuccess — 밀린 주기는 건너뜀). 못 쓰면 false */
export const advanceCandidate = (
  context: RenewalContext,
  candidate: RenewalCandidate,
  payment: ProviderPayment,
): Promise<boolean> =>
  writeLeased(context, candidate, applyChargeSuccess(candidate.subscription.state, context.deps.now()), payment);

/**
 * 청구 성공 반영: 구독을 먼저 쓰고 결제를 DONE으로 닫는다.
 * 구독을 쓰지 못하면 결제를 닫지 않는다 — PENDING이 남아 다음 실행이 조회해 반영한다.
 * 구독은 썼는데 결제 닫기가 실패하면, 다음 실행이 isRenewalPaymentApplied로 알아보고 결제만 닫는다.
 */
export const applyRenewalSuccess = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
  orderId: string,
  payment: ProviderPayment,
): Promise<RenewalItemResult> => {
  if (!(await advanceCandidate(context, candidate, payment))) {
    return RenewalItemResult.SKIPPED;
  }

  await settleDone(context.deps, orderId, payment);

  return RenewalItemResult.CHARGED;
};

/**
 * 운영자 설정 오류로 청구하지 못한 구독: 재시도 횟수·상태는 그대로 두고 다음 청구 시각만 미룬다 (applyChargeDeferral).
 * 점유 토큰으로 쓰므로 점유도 풀린다. 못 쓰면(점유 상실) SKIPPED와 같다.
 */
export const deferCandidate = async (context: RenewalContext, candidate: RenewalCandidate): Promise<RenewalItemResult> => {
  await writeLeased(context, candidate, applyChargeDeferral(candidate.subscription.state, context.deps.now()), null);

  return RenewalItemResult.SKIPPED;
};

export interface RenewalFailureOptions {
  /** 재시도 횟수와 관계없이 빌링키를 지운다 (금액 불일치 승인) */
  shouldDeleteBillingKey?: boolean;
}

/**
 * 청구 실패를 구독에 반영한다 (applyChargeFailure): 4번째 실패(또는 요청 시) 빌링키를 지운다.
 * 못 쓰면(점유 상실) false — 호출자는 결제를 닫지 않는다(구독을 쓴 뒤에만 결제를 닫는다).
 */
export const applyRenewalFailure = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
  options: RenewalFailureOptions = {},
): Promise<boolean> => {
  const outcome = applyChargeFailure(candidate.subscription.state, context.deps.now());

  if (!(await writeLeased(context, candidate, outcome.state, null))) {
    return false;
  }

  if (outcome.shouldDeleteBillingKey || options.shouldDeleteBillingKey === true) {
    await discardBillingKey(context.deps, candidate.subscription.userId, candidate.billingKey);
  }

  return true;
};

/**
 * 기간이 끝난 해지 예약: EXPIRED로 쓴 뒤에만 점유 시점의 빌링키를 지운다.
 * 그 계정에 PENDING이 있으면(기간이 끝난 직후의 재구독 확정이 진행 중) 아무것도 하지 않고 점유를 푼다 —
 * 점유 시점의 빌링키가 새 구독의 키일 수 있어서다. claim_renewals도 첫 결제 PENDING이 있는 계정은 고르지 않는다(이중 방어).
 */
export const expireCandidate = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
): Promise<RenewalItemResult> => {
  const { userId } = candidate.subscription;

  if ((await context.deps.store.findPendingPayment(userId)) !== null) {
    context.deps.log('renewal_expire_pending_exists');

    return releaseCandidate(context, candidate);
  }

  const outcome = applyExpiration(candidate.subscription.state);

  if (!(await writeLeased(context, candidate, outcome.state, null))) {
    return RenewalItemResult.SKIPPED;
  }

  await discardBillingKey(context.deps, userId, candidate.billingKey);

  return RenewalItemResult.EXPIRED;
};
