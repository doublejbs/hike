import { buildOrderIdPrefix } from './BillingOrderId.ts';
import { settleFailed, settleNeedsReview } from './BillingPaymentSteps.ts';
import { resolveOrderName, resolvePrice } from './BillingPricing.ts';
import type { RenewalCandidate } from './BillingStorePort.ts';
import { PaymentClaimResult } from './PaymentClaimResult.ts';
import type { RenewalContext } from './RenewalContext.ts';
import { applyChargeSuccess } from './RenewalDecision.ts';
import { RenewalItemResult } from './RenewalItemResult.ts';
import { settleOwnPending } from './RenewalPendingSteps.ts';
import { applyRenewalFailure, applyRenewalSuccess, deferCandidate, releaseCandidate } from './RenewalWriteSteps.ts';
import { isNeedsReview, isOutcomeUnknown, isProviderConfigError } from './PortOneApiClient.ts';

/** 청구 수단이 없을 때 실패 코드 (빌링키가 지워짐) */
const BILLING_KEY_MISSING_CODE = 'BILLING_KEY_MISSING';

const toFailureResult = (isWritten: boolean): RenewalItemResult =>
  isWritten ? RenewalItemResult.FAILED : RenewalItemResult.SKIPPED;

/**
 * 청구 시각이 된 구독 한 건 (RenewalAction.CHARGE).
 * 1. 이 계정에 PENDING이 남아 있으면 조회해 결과만 반영한다 (settleOwnPending).
 * 2. 계정 단위 잠금 안에서 점유 확인 + PENDING 선점(시도 번호는 DB가 정함) — 이번 청구로 열릴 주기(밀린 주기를 건너뛴 주기)의
 *    시작 날짜로 주문번호를 만든다. 같은 날 시도 번호 0–9를 다 쓰면(ATTEMPTS_EXHAUSTED) 청구 없이 실패로 센다.
 * 3. 청구(주문번호 = 포트원 paymentId — 같은 paymentId는 한 번만 결제된다) → 성공·실패·운영자 확인(금액 불일치·테스트 채널·
 *    다른 빌링키 — NEEDS_REVIEW·빌링키 삭제)·불명(PENDING 유지, 점유 해제).
 *    운영자 설정 오류(UNAUTHORIZED·FORBIDDEN·CHANNEL_NOT_FOUND)는 고객 실패로 세지 않는다: 이번 결제 행은 그 코드로 FAILED로 닫고
 *    (포트원이 결제를 만들지 않았다 — PENDING으로 두면 다음 실행의 조회가 "결제 없음"으로 고객 실패를 센다) 다음 청구 시각만 미룬다.
 */
export const chargeCandidate = async (
  context: RenewalContext,
  candidate: RenewalCandidate,
): Promise<RenewalItemResult> => {
  const { deps } = context;
  const { userId, state } = candidate.subscription;
  const pending = await deps.store.findPendingPayment(userId);

  if (pending !== null) {
    return settleOwnPending(context, candidate, pending);
  }

  if (candidate.billingKey === null || candidate.customerKey === null) {
    deps.log('renewal_charge_failed', { code: BILLING_KEY_MISSING_CODE });

    return toFailureResult(await applyRenewalFailure(context, candidate));
  }

  const nextState = applyChargeSuccess(state, deps.now());
  const amount = resolvePrice(state.planInterval);
  const claim = await deps.store.claimRenewalPayment({
    userId,
    lease: candidate.lease,
    orderIdPrefix: buildOrderIdPrefix(userId, new Date(nextState.currentPeriodStart)),
    planInterval: state.planInterval,
    amount,
  });

  if (claim.result === PaymentClaimResult.ATTEMPTS_EXHAUSTED) {
    deps.log('renewal_attempts_exhausted', { code: claim.result });

    return toFailureResult(await applyRenewalFailure(context, candidate));
  }

  if (claim.result !== PaymentClaimResult.CLAIMED) {
    deps.log('renewal_claim_rejected', { code: claim.result });

    return releaseCandidate(context, candidate);
  }

  const { orderId } = claim;
  const charged = await deps.payments.chargeBilling({
    billingKey: candidate.billingKey,
    customerKey: candidate.customerKey,
    amount,
    orderId,
    orderName: resolveOrderName(state.planInterval),
  });

  if (charged.ok) {
    return applyRenewalSuccess(context, candidate, orderId, charged.payment);
  }

  if (isNeedsReview(charged)) {
    // 그대로 반영할 수 없는 승인(금액 다름·테스트 채널·다른 빌링키): 실패로 닫지 않고 운영자 확인.
    // 빌링키를 지우므로 같은 주기가 새 주문번호로 다시 청구되지 않는다
    if (!(await applyRenewalFailure(context, candidate, { shouldDeleteBillingKey: true }))) {
      return RenewalItemResult.SKIPPED;
    }

    await settleNeedsReview(deps, orderId, charged.approvedPayment, charged.reviewReason);

    return RenewalItemResult.NEEDS_REVIEW;
  }

  if (isProviderConfigError(charged)) {
    // 운영자 설정 오류: 재시도 횟수·상태·빌링키는 그대로. 결제 행을 닫고 다음 청구 시각만 미룬다(시도 번호를 매시간 쓰지 않게)
    deps.log('renewal_provider_config_error', { code: charged.code });
    await settleFailed(deps, orderId, charged.code);

    return deferCandidate(context, candidate);
  }

  if (isOutcomeUnknown(charged)) {
    // 결과 불명: PENDING을 남기고 점유를 푼다 — 다음 실행이 orderId로 조회한 뒤에만 다시 청구한다
    deps.log('renewal_charge_unknown', { code: charged.code });

    return releaseCandidate(context, candidate);
  }

  deps.log('renewal_charge_failed', { code: charged.code });

  if (!(await applyRenewalFailure(context, candidate))) {
    return RenewalItemResult.SKIPPED;
  }

  await settleFailed(deps, orderId, charged.code);

  return RenewalItemResult.FAILED;
};
