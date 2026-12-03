import type { BillingDeps } from './BillingDeps.ts';
import {
  discardBillingKey,
  resolveApprovedAt,
  resolvePendingPayment,
  settleDone,
  settleFailed,
  settleNeedsReview,
} from './BillingPaymentSteps.ts';
import type { PendingOutcome } from './BillingPaymentSteps.ts';
import type { PaymentRecord, RenewalCandidate } from './BillingStorePort.ts';
import { isFirstPaymentApplied, writeFirstSubscription } from './FirstSubscription.ts';
import { PaymentKind } from './PaymentKind.ts';
import { PendingResolution } from './PendingResolution.ts';
import { PENDING_STALE_MS, isOverBudget } from './RenewalContext.ts';
import type { RenewalContext } from './RenewalContext.ts';
import { createInitialState, isRenewalPaymentApplied } from './RenewalDecision.ts';
import type { RenewalState } from './RenewalDecision.ts';
import { RenewalItemResult } from './RenewalItemResult.ts';
import { advanceCandidate, applyRenewalFailure, applyRenewalSuccess, releaseCandidate } from './RenewalWriteSteps.ts';
import { ReviewReason } from './ReviewReason.ts';
import { SubscriptionStatus } from './SubscriptionStatus.ts';
import type { TossPayment } from './TossApiClient.ts';

/** 한 번에 정리하는 오래된 PENDING 수 */
const STALE_BATCH_SIZE = 50;

/** 실패로 닫는다. 이미 닫혀 있었으면(다른 실행이 먼저 닫음) SKIPPED */
const closeAsFailed = async (deps: BillingDeps, orderId: string, failureCode: string): Promise<RenewalItemResult> => {
  const settledId = await settleFailed(deps, orderId, failureCode);

  return settledId === null ? RenewalItemResult.SKIPPED : RenewalItemResult.RESOLVED;
};

/** 확인된 첫 결제 승인 반영: 이미 반영됐으면 닫기만, 새 구독을 만들 수 있으면 만들고, 아니면 NEEDS_REVIEW */
const applyStaleFirstApproval = async (
  deps: BillingDeps,
  pending: PaymentRecord,
  payment: TossPayment,
): Promise<RenewalItemResult> => {
  const existing = await deps.store.findSubscription(pending.userId);

  if (isFirstPaymentApplied(existing, pending)) {
    // billing-confirm이 구독은 썼지만 결제를 닫지 못한 경우
    await settleDone(deps, pending.orderId, payment);

    return RenewalItemResult.RESOLVED;
  }

  const isWritten = await writeFirstSubscription(
    deps,
    {
      userId: pending.userId,
      state: createInitialState(resolveApprovedAt(payment.approvedAt, pending.createdAt), pending.planInterval),
      cardIssuerCode: payment.cardIssuerCode,
      cardNumberMasked: payment.cardNumberMasked,
    },
    existing?.version ?? null,
  );

  if (isWritten) {
    await settleDone(deps, pending.orderId, payment);

    return RenewalItemResult.RESOLVED;
  }

  await settleNeedsReview(deps, pending.orderId, payment, ReviewReason.SUBSCRIPTION_NOT_STARTABLE);

  return RenewalItemResult.NEEDS_REVIEW;
};

/** 이 첫 결제를 위해 발급해 저장한 빌링키를 지운다 (구독이 만들어지지 않았다) */
const discardFirstPaymentKey = async (deps: BillingDeps, userId: string): Promise<void> => {
  const customer = await deps.store.findCustomer(userId);

  await discardBillingKey(deps, userId, customer?.billingKey ?? null);
};

/** 첫 결제 PENDING 반영 */
const settleStaleFirstPayment = async (
  deps: BillingDeps,
  pending: PaymentRecord,
  outcome: PendingOutcome,
): Promise<RenewalItemResult> => {
  if (outcome.resolution === PendingResolution.DONE) {
    return applyStaleFirstApproval(deps, pending, outcome.payment);
  }

  if (outcome.resolution === PendingResolution.AMOUNT_MISMATCH) {
    await settleNeedsReview(deps, pending.orderId, outcome.payment, ReviewReason.AMOUNT_MISMATCH);
    await discardFirstPaymentKey(deps, pending.userId);

    return RenewalItemResult.NEEDS_REVIEW;
  }

  if (outcome.resolution === PendingResolution.UNRESOLVED) {
    return RenewalItemResult.SKIPPED;
  }

  const result = await closeAsFailed(deps, pending.orderId, outcome.failureCode);

  if (result === RenewalItemResult.RESOLVED) {
    await discardFirstPaymentKey(deps, pending.userId);
  }

  return result;
};

/**
 * 청구 대상이 아닌(해지·만료된) 구독에 남은 갱신 PENDING: 승인됐으면 NEEDS_REVIEW, 아니면 FAILED로 닫는다.
 * 구독이 청구 대상이 아니므로 같은 주기가 다시 청구되지 않는다.
 */
const settleOrphanRenewal = async (
  deps: BillingDeps,
  pending: PaymentRecord,
  outcome: PendingOutcome,
): Promise<RenewalItemResult> => {
  if (outcome.resolution === PendingResolution.DONE || outcome.resolution === PendingResolution.AMOUNT_MISMATCH) {
    const reason =
      outcome.resolution === PendingResolution.DONE ? ReviewReason.SUBSCRIPTION_NOT_ACTIVE : ReviewReason.AMOUNT_MISMATCH;

    await settleNeedsReview(deps, pending.orderId, outcome.payment, reason);

    return RenewalItemResult.NEEDS_REVIEW;
  }

  if (outcome.resolution === PendingResolution.FAILED) {
    return closeAsFailed(deps, pending.orderId, outcome.failureCode);
  }

  return RenewalItemResult.SKIPPED;
};

/**
 * 이미 구독에 반영된(isRenewalPaymentApplied) 갱신 PENDING을 조회 결과대로 닫기만 한다 — 구독은 다시 쓰지 않는다.
 * 구독 쓰기 뒤 결제 닫기가 DB 오류로 실패한 경우다. 다시 반영하면 주기를 한 번 더 넘기거나(무료 주기) 실패를 두 번 센다.
 */
const closeAppliedRenewal = async (
  deps: BillingDeps,
  pending: PaymentRecord,
  state: RenewalState,
  outcome: PendingOutcome,
): Promise<RenewalItemResult> => {
  if (outcome.resolution === PendingResolution.DONE && pending.planInterval === state.planInterval) {
    await settleDone(deps, pending.orderId, outcome.payment);

    return RenewalItemResult.RESOLVED;
  }

  if (outcome.resolution === PendingResolution.DONE || outcome.resolution === PendingResolution.AMOUNT_MISMATCH) {
    const reason =
      outcome.resolution === PendingResolution.DONE ? ReviewReason.INTERVAL_MISMATCH : ReviewReason.AMOUNT_MISMATCH;

    await settleNeedsReview(deps, pending.orderId, outcome.payment, reason);

    return RenewalItemResult.NEEDS_REVIEW;
  }

  if (outcome.resolution === PendingResolution.FAILED) {
    return closeAsFailed(deps, pending.orderId, outcome.failureCode);
  }

  return RenewalItemResult.SKIPPED;
};

const isChargeable = (status: SubscriptionStatus | undefined): boolean =>
  status === SubscriptionStatus.ACTIVE || status === SubscriptionStatus.PAST_DUE;

/**
 * 오래된 PENDING 정리 (점유 전 단계). 정리한 건마다 결과를 돌려준다.
 * - 첫 결제(FIRST): orderId로 조회해 승인이면 구독을 만들고(못 만들면 NEEDS_REVIEW), 결제 없음·실패면 FAILED·빌링키 삭제.
 * - 갱신(RENEWAL)인데 구독이 청구 대상(ACTIVE·PAST_DUE)이 아니면 결과만 닫는다(승인이면 NEEDS_REVIEW).
 * - 청구 대상인 구독의 갱신 PENDING이 이미 반영된 것이면(구독 쓰기 뒤 닫기 실패) 다음 청구 시각을 기다리지 않고
 *   여기서 조회해 닫기만 한다 — 그동안 해지·웹훅이 PENDING에 막히지 않게.
 *   반영 전인 것은 점유 뒤 settleOwnPending이 처리한다(결과에 넣지 않는다).
 */
export const resolveStalePendings = async (context: RenewalContext): Promise<RenewalItemResult[]> => {
  const { deps } = context;
  const stale = await deps.store.listStalePendingPayments(deps.now() - PENDING_STALE_MS, STALE_BATCH_SIZE);
  const results: RenewalItemResult[] = [];

  for (const pending of stale) {
    if (isOverBudget(context)) {
      break;
    }

    const subscription = pending.kind === PaymentKind.RENEWAL ? await deps.store.findSubscription(pending.userId) : null;

    if (subscription !== null && isChargeable(subscription.state.status)) {
      if (isRenewalPaymentApplied(subscription.state, pending.createdAt)) {
        results.push(await closeAppliedRenewal(deps, pending, subscription.state, await resolvePendingPayment(deps, pending)));
      }

      continue;
    }

    const outcome = await resolvePendingPayment(deps, pending);
    const result =
      pending.kind === PaymentKind.FIRST
        ? await settleStaleFirstPayment(deps, pending, outcome)
        : await settleOrphanRenewal(deps, pending, outcome);

    results.push(result);
  }

  return results;
};

/**
 * 점유한 구독에 남은 갱신 PENDING을 조회해 반영한다 (이번 실행에서는 새로 청구하지 않는다).
 * 첫 결제이거나 아직 응답을 기다리는 중일 수 있는(10분 미만) PENDING은 건드리지 않는다.
 * 금액은 그 PENDING의 amount와 승인 금액이 같은지로 판단한다(resolvePendingPayment) — 요금을 바꿔 배포한 뒤
 * 남은 옛 금액 결제도 정상 승인으로 반영해 같은 주기를 다시 청구하지 않는다.
 */
export const settleOwnPending = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
  pending: PaymentRecord,
): Promise<RenewalItemResult> => {
  const { deps } = context;

  if (pending.kind !== PaymentKind.RENEWAL || deps.now() - pending.createdAt < PENDING_STALE_MS) {
    return releaseCandidate(context, candidate);
  }

  const outcome = await resolvePendingPayment(deps, pending);

  if (outcome.resolution === PendingResolution.UNRESOLVED) {
    return releaseCandidate(context, candidate);
  }

  const { state } = candidate.subscription;

  if (isRenewalPaymentApplied(state, pending.createdAt)) {
    // 보통은 resolveStalePendings가 먼저 닫는다 (방어)
    const result = await closeAppliedRenewal(deps, pending, state, outcome);

    await releaseCandidate(context, candidate);

    return result;
  }

  if (outcome.resolution === PendingResolution.DONE) {
    if (pending.planInterval === state.planInterval) {
      return applyRenewalSuccess(context, candidate, pending.orderId, outcome.payment);
    }

    // 주기가 다른 승인: 고객은 이미 돈을 냈으므로 다음 주기로 넘겨(같은 주기를 다시 청구하지 않게) 이용하게 하고,
    // 주기 차이(금액 차이)는 운영자가 NEEDS_REVIEW로 확인해 정산한다.
    if (!(await advanceCandidate(context, candidate, outcome.payment))) {
      return RenewalItemResult.SKIPPED;
    }

    await settleNeedsReview(deps, pending.orderId, outcome.payment, ReviewReason.INTERVAL_MISMATCH);

    return RenewalItemResult.NEEDS_REVIEW;
  }

  if (outcome.resolution === PendingResolution.AMOUNT_MISMATCH) {
    // 금액이 다른 승인: 실패로 닫지 않고 운영자 확인. 빌링키를 지우므로 다음 청구는 토스 호출 없이 실패해
    // 같은 주기가 다시 청구되지 않는다(재시도 뒤 만료).
    if (!(await applyRenewalFailure(context, candidate, { shouldDeleteBillingKey: true }))) {
      return RenewalItemResult.SKIPPED;
    }

    await settleNeedsReview(deps, pending.orderId, outcome.payment, ReviewReason.AMOUNT_MISMATCH);

    return RenewalItemResult.NEEDS_REVIEW;
  }

  if (!(await applyRenewalFailure(context, candidate))) {
    return RenewalItemResult.SKIPPED;
  }

  await settleFailed(deps, pending.orderId, outcome.failureCode);

  return RenewalItemResult.FAILED;
};
