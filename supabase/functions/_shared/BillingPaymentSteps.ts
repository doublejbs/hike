import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps } from './BillingDeps.ts';
import type { PaymentRecord } from './BillingStorePort.ts';
import { PaymentStatus } from './PaymentStatus.ts';
import { PendingResolution } from './PendingResolution.ts';
import { ReviewReason } from './ReviewReason.ts';
import { isOutcomeUnknown, isProviderConfigError, mapPaymentErrorCode } from './PortOneApiClient.ts';
import type { PaymentFailure, ProviderPayment } from './PortOneApiClient.ts';
import { ProviderPaymentStatus } from './ProviderPaymentStatus.ts';

/** 조회 결과 결제가 없을 때 failure_code */
const PAYMENT_NOT_FOUND_CODE = 'PAYMENT_NOT_FOUND';

/** 운영자 확인이 필요한 결제 로그 이벤트 (docs/ServerSetup.md 9.9) */
export const NEEDS_REVIEW_EVENT = 'payment_needs_review';

/**
 * 결제 대행사 실패를 클라이언트 오류 코드로: 설정 없음·운영자 설정 오류(UNAUTHORIZED·FORBIDDEN·CHANNEL_NOT_FOUND) → NOT_CONFIGURED,
 * 결과 불명 → UNKNOWN, 그 밖은 코드별 분류
 */
export const mapPaymentFailure = (failure: PaymentFailure): BillingErrorCode => {
  if (isProviderConfigError(failure)) {
    return BillingErrorCode.NOT_CONFIGURED;
  }

  if (isOutcomeUnknown(failure)) {
    return BillingErrorCode.UNKNOWN;
  }

  return mapPaymentErrorCode(failure.code);
};

/** 승인된 결제로 PENDING 닫기 */
export const settleDone = (deps: BillingDeps, orderId: string, payment: ProviderPayment): Promise<string | null> =>
  deps.store.settlePayment(orderId, {
    status: PaymentStatus.DONE,
    paymentKey: payment.paymentKey,
    approvedAt: payment.approvedAt,
    receiptUrl: payment.receiptUrl,
    failureCode: null,
  });

/** 실패로 PENDING 닫기 (실패 코드만 남긴다) */
export const settleFailed = (deps: BillingDeps, orderId: string, failureCode: string): Promise<string | null> =>
  deps.store.settlePayment(orderId, {
    status: PaymentStatus.FAILED,
    paymentKey: null,
    approvedAt: null,
    receiptUrl: null,
    failureCode,
  });

/**
 * 승인됐지만 구독에 반영할 수 없는 결제를 NEEDS_REVIEW로 닫는다 (자동 환불하지 않음).
 * 로그에는 이벤트·사유 코드·payments.id만 남긴다.
 */
export const settleNeedsReview = async (
  deps: BillingDeps,
  orderId: string,
  payment: ProviderPayment,
  reasonCode: ReviewReason,
): Promise<void> => {
  const paymentId = await deps.store.settlePayment(orderId, {
    status: PaymentStatus.NEEDS_REVIEW,
    paymentKey: payment.paymentKey,
    approvedAt: payment.approvedAt,
    receiptUrl: payment.receiptUrl,
    failureCode: reasonCode,
  });

  deps.log(NEEDS_REVIEW_EVENT, paymentId === null ? { code: reasonCode } : { code: reasonCode, paymentId });
};

/** 포트원에서 빌링키 삭제. 실패해도 흐름을 멈추지 않고 code만 기록한다 (운영자가 포트원 콘솔에서 정리) */
export const deleteBillingKeyQuietly = async (deps: BillingDeps, billingKey: string): Promise<void> => {
  const result = await deps.payments.deleteBillingKey(billingKey);

  if (!result.ok) {
    deps.log('billing_key_delete_failed', { code: result.code });
  }
};

/** 포트원에서 빌링키를 지우고, DB에 저장된 값이 그 키일 때만 지운다 */
export const discardBillingKey = async (deps: BillingDeps, userId: string, billingKey: string | null): Promise<void> => {
  if (billingKey === null) {
    return;
  }

  await deleteBillingKeyQuietly(deps, billingKey);
  await deps.store.clearBillingKey(userId, billingKey);
};

/** 승인 시각(포트원 paidAt)을 epoch ms로. 없거나 해석할 수 없으면 fallback */
export const resolveApprovedAt = (approvedAt: string | null, fallbackMs: number): number => {
  const ms = approvedAt === null ? Number.NaN : Date.parse(approvedAt);

  return Number.isFinite(ms) ? ms : fallbackMs;
};

export type PendingOutcome =
  | { resolution: PendingResolution.DONE; payment: ProviderPayment }
  | { resolution: PendingResolution.NEEDS_REVIEW; payment: ProviderPayment; reason: ReviewReason }
  | { resolution: PendingResolution.FAILED; failureCode: string }
  | { resolution: PendingResolution.UNRESOLVED };

/**
 * PENDING으로 남은 결제를 포트원에 orderId(paymentId)로 조회한다.
 * 승인 완료·금액 일치 → DONE, 승인됐지만 금액 다름·일부 취소·허용되지 않은 테스트 채널 → NEEDS_REVIEW(사유와 함께 운영자 확인),
 * 결제 없음(404)·실패·전액 취소 → FAILED, 조회 실패·진행 중(준비·대기 — 다시 청구하지 않는 쪽) → UNRESOLVED.
 * 테스트 채널 승인은 실결제가 아니므로 DONE으로 보지 않는다 — FAILED로 닫아 새 주문번호로 다시 청구하지도 않는다.
 */
export const resolvePendingPayment = async (deps: BillingDeps, pending: PaymentRecord): Promise<PendingOutcome> => {
  const found = await deps.payments.findPaymentByOrderId(pending.orderId);

  if (!found.ok) {
    deps.log('pending_lookup_failed', { code: found.code });

    return { resolution: PendingResolution.UNRESOLVED };
  }

  if (found.payment === null) {
    return { resolution: PendingResolution.FAILED, failureCode: PAYMENT_NOT_FOUND_CODE };
  }

  if (found.payment.status === ProviderPaymentStatus.IN_PROGRESS) {
    return { resolution: PendingResolution.UNRESOLVED };
  }

  const isApproved =
    found.payment.status === ProviderPaymentStatus.PAID || found.payment.status === ProviderPaymentStatus.PARTIAL_CANCELLED;

  if (isApproved && !found.payment.isChannelAllowed) {
    return { resolution: PendingResolution.NEEDS_REVIEW, payment: found.payment, reason: ReviewReason.TEST_CHANNEL };
  }

  if (found.payment.status === ProviderPaymentStatus.PARTIAL_CANCELLED) {
    // 승인됐던 결제가 일부 취소됐다 — 실패로 닫지 않고 운영자 확인으로 넘긴다
    return { resolution: PendingResolution.NEEDS_REVIEW, payment: found.payment, reason: ReviewReason.AMOUNT_MISMATCH };
  }

  if (found.payment.status !== ProviderPaymentStatus.PAID) {
    return { resolution: PendingResolution.FAILED, failureCode: found.payment.status };
  }

  if (found.payment.totalAmount !== pending.amount) {
    return { resolution: PendingResolution.NEEDS_REVIEW, payment: found.payment, reason: ReviewReason.AMOUNT_MISMATCH };
  }

  return { resolution: PendingResolution.DONE, payment: found.payment };
};
