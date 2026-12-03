import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps } from './BillingDeps.ts';
import type { PaymentRecord } from './BillingStorePort.ts';
import { PaymentStatus } from './PaymentStatus.ts';
import { PendingResolution } from './PendingResolution.ts';
import type { ReviewReason } from './ReviewReason.ts';
import {
  TOSS_NOT_CONFIGURED_CODE,
  TOSS_PAYMENT_DONE,
  isOutcomeUnknown,
  mapTossErrorCode,
} from './TossApiClient.ts';
import type { TossFailure, TossPayment } from './TossApiClient.ts';

/** 토스가 아직 끝나지 않은 결제에 쓰는 상태 (이 상태면 PENDING을 닫지 않는다) */
const IN_PROGRESS_STATUSES = new Set(['READY', 'IN_PROGRESS', 'WAITING_FOR_DEPOSIT']);
/** 조회 결과 결제가 없을 때 failure_code */
const PAYMENT_NOT_FOUND_CODE = 'PAYMENT_NOT_FOUND';

/** 운영자 확인이 필요한 결제 로그 이벤트 (docs/ServerSetup.md 9.9) */
export const NEEDS_REVIEW_EVENT = 'payment_needs_review';

/** 토스 실패를 클라이언트 오류 코드로: 설정 없음 → NOT_CONFIGURED, 결과 불명 → UNKNOWN, 사용자 취소는 서버에선 결제 실패 */
export const mapTossFailure = (failure: TossFailure): BillingErrorCode => {
  if (failure.code === TOSS_NOT_CONFIGURED_CODE) {
    return BillingErrorCode.NOT_CONFIGURED;
  }

  if (isOutcomeUnknown(failure)) {
    return BillingErrorCode.UNKNOWN;
  }

  const mapped = mapTossErrorCode(failure.code);

  return mapped === BillingErrorCode.USER_CANCELED ? BillingErrorCode.PAYMENT_FAILED : mapped;
};

/** 승인된 결제로 PENDING 닫기 */
export const settleDone = (deps: BillingDeps, orderId: string, payment: TossPayment): Promise<string | null> =>
  deps.store.settlePayment(orderId, {
    status: PaymentStatus.DONE,
    paymentKey: payment.paymentKey,
    approvedAt: payment.approvedAt,
    receiptUrl: payment.receiptUrl,
    failureCode: null,
  });

/** 실패로 PENDING 닫기 (토스 code만 남긴다) */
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
  payment: TossPayment,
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

/** 토스에서 빌링키 삭제. 실패해도 흐름을 멈추지 않고 code만 기록한다 (운영자가 상점관리자에서 정리) */
export const deleteBillingKeyQuietly = async (deps: BillingDeps, billingKey: string): Promise<void> => {
  const result = await deps.toss.deleteBillingKey(billingKey);

  if (!result.ok) {
    deps.log('billing_key_delete_failed', { code: result.code });
  }
};

/** 토스에서 빌링키를 지우고, DB에 저장된 값이 그 키일 때만 지운다 */
export const discardBillingKey = async (deps: BillingDeps, userId: string, billingKey: string | null): Promise<void> => {
  if (billingKey === null) {
    return;
  }

  await deleteBillingKeyQuietly(deps, billingKey);
  await deps.store.clearBillingKey(userId, billingKey);
};

/** 승인 시각(토스 approvedAt)을 epoch ms로. 없거나 해석할 수 없으면 fallback */
export const resolveApprovedAt = (approvedAt: string | null, fallbackMs: number): number => {
  const ms = approvedAt === null ? Number.NaN : Date.parse(approvedAt);

  return Number.isFinite(ms) ? ms : fallbackMs;
};

export type PendingOutcome =
  | { resolution: PendingResolution.DONE; payment: TossPayment }
  | { resolution: PendingResolution.AMOUNT_MISMATCH; payment: TossPayment }
  | { resolution: PendingResolution.FAILED; failureCode: string }
  | { resolution: PendingResolution.UNRESOLVED };

/**
 * PENDING으로 남은 결제를 토스에 orderId로 조회한다.
 * 승인 완료·금액 일치 → DONE, 승인됐지만 금액 다름 → AMOUNT_MISMATCH, 결제 없음(404)·실패·취소 → FAILED,
 * 조회 실패·진행 중 → UNRESOLVED.
 */
export const resolvePendingPayment = async (deps: BillingDeps, pending: PaymentRecord): Promise<PendingOutcome> => {
  const found = await deps.toss.findPaymentByOrderId(pending.orderId);

  if (!found.ok) {
    deps.log('pending_lookup_failed', { code: found.code });

    return { resolution: PendingResolution.UNRESOLVED };
  }

  if (found.payment === null) {
    return { resolution: PendingResolution.FAILED, failureCode: PAYMENT_NOT_FOUND_CODE };
  }

  if (IN_PROGRESS_STATUSES.has(found.payment.status)) {
    return { resolution: PendingResolution.UNRESOLVED };
  }

  if (found.payment.status !== TOSS_PAYMENT_DONE) {
    return { resolution: PendingResolution.FAILED, failureCode: found.payment.status };
  }

  if (found.payment.totalAmount !== pending.amount) {
    return { resolution: PendingResolution.AMOUNT_MISMATCH, payment: found.payment };
  }

  return { resolution: PendingResolution.DONE, payment: found.payment };
};
