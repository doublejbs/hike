import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps, HandlerResult } from './BillingDeps.ts';
import { respondError, respondOk } from './BillingDeps.ts';
import { buildChargeIdempotencyKey, buildIssueIdempotencyKey, buildOrderIdPrefix } from './BillingOrderId.ts';
import {
  deleteBillingKeyQuietly,
  mapTossFailure,
  resolveApprovedAt,
  settleDone,
  settleFailed,
  settleNeedsReview,
} from './BillingPaymentSteps.ts';
import { resolveOrderName, resolvePrice } from './BillingPricing.ts';
import { parseConfirmRequest } from './BillingRequestValidator.ts';
import { BillingStoreError } from './BillingStoreError.ts';
import { writeFirstSubscription } from './FirstSubscription.ts';
import { PaymentClaimResult } from './PaymentClaimResult.ts';
import type { PlanInterval } from './PlanInterval.ts';
import { canStartSubscription, createInitialState } from './RenewalDecision.ts';
import { ReviewReason } from './ReviewReason.ts';
import { isAmountMismatch, isOutcomeUnknown } from './TossApiClient.ts';
import type { AmountMismatchFailure, TossFailure, TossPayment } from './TossApiClient.ts';

/** 선점이 끝난 첫 결제 한 건 */
interface FirstPaymentContext {
  deps: BillingDeps;
  userId: string;
  authKey: string;
  customerKey: string;
  interval: PlanInterval;
  amount: number;
  orderId: string;
  /** 선점 시점의 구독 version (행이 없으면 null) — 첫 구독 쓰기의 compare-and-set 기대값 */
  subscriptionVersion: number | null;
  /** 선점 시점에 저장돼 있던 (끝난 이전 구독의) 빌링키 */
  previousBillingKey: string | null;
}

/** 예외 정리로 결제를 닫을 때의 failure_code */
const CLEANUP_FAILURE_CODE = 'SERVER_ERROR';

const CLAIM_FAILURE_CODES: Record<Exclude<PaymentClaimResult, PaymentClaimResult.CLAIMED>, BillingErrorCode> = {
  [PaymentClaimResult.CUSTOMER_KEY_MISMATCH]: BillingErrorCode.CUSTOMER_KEY_MISMATCH,
  [PaymentClaimResult.ALREADY_SUBSCRIBED]: BillingErrorCode.ALREADY_SUBSCRIBED,
  // 같은 계정의 다른 결제가 진행 중이거나 결과 확인 전이다
  [PaymentClaimResult.PAYMENT_IN_PROGRESS]: BillingErrorCode.UNKNOWN,
  // 같은 날 시도 번호 0–9를 다 썼다 (하루 10번) — 다음 날(KST) 다시 시도할 수 있다
  [PaymentClaimResult.ATTEMPTS_EXHAUSTED]: BillingErrorCode.PAYMENT_FAILED,
  [PaymentClaimResult.LEASE_LOST]: BillingErrorCode.UNKNOWN,
};

/** 승인 성공: 구독을 먼저 쓰고(쓰기가 예외로 끝나면 PENDING이 남아 billing-renew가 회수) 결제를 DONE으로 닫는다 */
const applyFirstSuccess = async (
  context: FirstPaymentContext,
  billingKey: string,
  payment: TossPayment,
): Promise<HandlerResult> => {
  const { deps } = context;
  const isWritten = await writeFirstSubscription(
    deps,
    {
      userId: context.userId,
      state: createInitialState(resolveApprovedAt(payment.approvedAt, deps.now()), context.interval),
      cardIssuerCode: payment.cardIssuerCode,
      cardNumberMasked: payment.cardNumberMasked,
    },
    context.subscriptionVersion,
  );

  if (!isWritten) {
    await settleNeedsReview(deps, context.orderId, payment, ReviewReason.SUBSCRIPTION_NOT_STARTABLE);

    return respondError(BillingErrorCode.UNKNOWN);
  }

  await settleDone(deps, context.orderId, payment);

  if (context.previousBillingKey !== null && context.previousBillingKey !== billingKey) {
    // 끝난 이전 구독의 빌링키가 남아 있었다 — 새 키로 바뀌었으니 지운다
    await deleteBillingKeyQuietly(deps, context.previousBillingKey);
  }

  return respondOk();
};

/** 실패가 확정된 결제(또는 금액 불일치 승인) 정리: 새 빌링키를 토스에서 지우고 저장값을 이전 값으로 되돌린다 */
const discardNewBillingKey = async (context: FirstPaymentContext, billingKey: string): Promise<void> => {
  await deleteBillingKeyQuietly(context.deps, billingKey);
  await context.deps.store.setBillingKey(context.userId, context.previousBillingKey);
};

/** 청구 실패 처리: 금액 불일치 승인 → NEEDS_REVIEW, 결과 불명 → PENDING 유지, 실패 확정 → FAILED */
const handleChargeFailure = async (
  context: FirstPaymentContext,
  billingKey: string,
  failure: TossFailure | AmountMismatchFailure,
): Promise<HandlerResult> => {
  const { deps } = context;

  if (isAmountMismatch(failure)) {
    // 승인은 났지만 금액이 다르다: 실패로 닫지 않고 운영자 확인으로 넘기되, 더 청구되지 않게 빌링키는 지운다
    await settleNeedsReview(deps, context.orderId, failure.approvedPayment, ReviewReason.AMOUNT_MISMATCH);
    await discardNewBillingKey(context, billingKey);

    return respondError(BillingErrorCode.PAYMENT_FAILED);
  }

  if (isOutcomeUnknown(failure)) {
    // PENDING·빌링키를 남긴다 — billing-renew가 orderId로 조회해 DONE이면 구독을 만든다
    deps.log('confirm_charge_unknown', { code: failure.code });

    return respondError(BillingErrorCode.UNKNOWN);
  }

  deps.log('confirm_charge_failed', { code: failure.code });
  await settleFailed(deps, context.orderId, failure.code);
  await discardNewBillingKey(context, billingKey);

  return respondError(mapTossFailure(failure));
};

/** 정리 단계의 DB 호출: 실패해도 원래 예외를 덮지 않고 코드만 기록한다 */
const runCleanupStep = async (context: FirstPaymentContext, step: () => Promise<unknown>): Promise<void> => {
  try {
    await step();
  } catch (error) {
    context.deps.log('confirm_cleanup_failed', { code: error instanceof BillingStoreError ? error.code : 'UNKNOWN' });
  }
};

/**
 * 발급 뒤 단계에서 DB 예외가 나면: 결제를 시도하지 않았거나 실패가 확정된 경우에만
 * 새 빌링키를 토스에서 지우고, 저장값을 이전 값으로 되돌리고(지워진 키가 DB에 남지 않게), 결제를 FAILED로 닫아 본다.
 * DB 단계가 또 실패하면 PENDING이 남아 billing-renew가 조회 후 정리한다. 승인·불명이면 아무것도 지우지 않는다.
 */
const cleanUpAfterException = async (context: FirstPaymentContext, billingKey: string): Promise<void> => {
  await deleteBillingKeyQuietly(context.deps, billingKey);
  await runCleanupStep(context, () => context.deps.store.setBillingKey(context.userId, context.previousBillingKey));
  await runCleanupStep(context, () => settleFailed(context.deps, context.orderId, CLEANUP_FAILURE_CODE));
};

/** 빌링키 발급 → 저장 → 첫 결제 → 결과 반영 */
const runFirstPayment = async (context: FirstPaymentContext): Promise<HandlerResult> => {
  const { deps } = context;
  const issued = await deps.toss.issueBillingKey({
    authKey: context.authKey,
    customerKey: context.customerKey,
    idempotencyKey: buildIssueIdempotencyKey(context.orderId),
  });

  if (!issued.ok) {
    // 청구 전이므로 결제는 일어나지 않았다
    deps.log('confirm_issue_failed', { code: issued.code });
    await settleFailed(deps, context.orderId, issued.code);

    return respondError(mapTossFailure(issued));
  }

  const { billingKey } = issued.billing;
  // 새 빌링키를 지워도 되는지: 결제를 아직 시도하지 않았거나 실패가 확정됐을 때만 true
  let isDiscardable = true;

  try {
    await deps.store.setBillingKey(context.userId, billingKey);
    isDiscardable = false;

    const charged = await deps.toss.chargeBilling({
      billingKey,
      customerKey: context.customerKey,
      amount: context.amount,
      orderId: context.orderId,
      orderName: resolveOrderName(context.interval),
      idempotencyKey: buildChargeIdempotencyKey(context.orderId),
    });

    if (charged.ok) {
      return await applyFirstSuccess(context, billingKey, charged.payment);
    }

    isDiscardable = !isAmountMismatch(charged) && !isOutcomeUnknown(charged);

    return await handleChargeFailure(context, billingKey, charged);
  } catch (error) {
    if (isDiscardable) {
      await cleanUpAfterException(context, billingKey);
    }

    throw error;
  }
};

/**
 * billing-confirm: `{ authKey, customerKey, interval }` → `{ ok: true }`.
 * 1. 새 구독 허용 조건이 아니면 ALREADY_SUBSCRIBED (빠른 거부).
 * 2. 계정 단위 잠금 안에서 customerKey 확인·허용 조건 재확인·진행 중 결제 없음 확인과 PENDING 선점을 한 번에 한다
 *    (탭 두 개에서 서로 다른 authKey로 확정해도 한 번만 결제된다). 모두 토스 호출 전이다.
 * 3. 빌링키 발급(멱등키) → 첫 결제(멱등키).
 *    - 성공: 구독을 compare-and-set으로 쓰고 결제를 DONE으로 닫는다. 쓸 수 없으면 NEEDS_REVIEW.
 *    - 금액 불일치 승인: NEEDS_REVIEW, 새 빌링키 삭제. 결과 불명: PENDING·빌링키 유지, UNKNOWN.
 *    - 실패 확정: FAILED, 새 빌링키를 토스에서 지우고 저장값을 이전 값으로. 구독은 만들지 않는다.
 */
export const confirmBilling = async (deps: BillingDeps, userId: string, body: unknown): Promise<HandlerResult> => {
  const request = parseConfirmRequest(body);

  if (!request.ok) {
    return respondError(request.code);
  }

  if (!deps.isTossConfigured) {
    return respondError(BillingErrorCode.NOT_CONFIGURED);
  }

  const startedAt = deps.now();
  const subscription = await deps.store.findSubscription(userId);

  if (!canStartSubscription(subscription?.state ?? null, startedAt)) {
    return respondError(BillingErrorCode.ALREADY_SUBSCRIBED);
  }

  const amount = resolvePrice(request.interval);
  const claim = await deps.store.claimFirstPayment({
    userId,
    customerKey: request.customerKey,
    orderIdPrefix: buildOrderIdPrefix(userId, new Date(startedAt)),
    planInterval: request.interval,
    amount,
  });

  if (claim.result !== PaymentClaimResult.CLAIMED) {
    deps.log('confirm_claim_rejected', { code: claim.result });

    return respondError(CLAIM_FAILURE_CODES[claim.result]);
  }

  return runFirstPayment({
    deps,
    userId,
    authKey: request.authKey,
    customerKey: request.customerKey,
    interval: request.interval,
    amount,
    orderId: claim.orderId,
    subscriptionVersion: claim.subscriptionVersion,
    previousBillingKey: claim.previousBillingKey,
  });
};
