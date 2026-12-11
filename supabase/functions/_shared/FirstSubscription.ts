import type { BillingDeps } from './BillingDeps.ts';
import type { PaymentRecord, SubscriptionContent, SubscriptionRecord } from './BillingStorePort.ts';
import { canStartSubscription } from './RenewalDecision.ts';
import { SubscriptionStatus } from './SubscriptionStatus.ts';
import { MAX_SUBSCRIPTION_WRITE_ATTEMPTS } from './SubscriptionUpdate.ts';
import { SubscriptionWriteMode } from './SubscriptionWriteMode.ts';
import { SubscriptionWriteResult } from './SubscriptionWriteResult.ts';

/** 포트원 승인 시각(anchor)과 DB 결제 생성 시각의 시계 차 허용 */
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * 첫 결제 승인 결과로 구독을 쓴다 (PAYMENT 모드 — 강제 덮어쓰기가 아니라 "행 없음 또는 기대 버전"일 때만).
 * 충돌하면 다시 읽어, 여전히 새 구독 허용 조건(구독 없음·EXPIRED·기간이 끝난 CANCELED)일 때만 그 버전으로 다시 쓴다.
 * 쓰지 못하면 false — 호출자가 결제를 NEEDS_REVIEW로 넘긴다.
 */
export const writeFirstSubscription = async (
  deps: BillingDeps,
  content: SubscriptionContent,
  expectedVersion: number | null,
): Promise<boolean> => {
  let version = expectedVersion;

  for (let attempt = 0; attempt < MAX_SUBSCRIPTION_WRITE_ATTEMPTS; attempt += 1) {
    const result = await deps.store.writeSubscription({
      content,
      expectedVersion: version,
      mode: SubscriptionWriteMode.PAYMENT,
    });

    if (result === SubscriptionWriteResult.APPLIED) {
      return true;
    }

    const record = await deps.store.findSubscription(content.userId);

    if (!canStartSubscription(record?.state ?? null, deps.now())) {
      return false;
    }

    version = record?.version ?? null;
  }

  return false;
};

/**
 * PENDING으로 남은 첫 결제가 이미 구독에 반영됐는지: billing-confirm이 구독을 쓴 뒤 결제를 닫지 못한 경우.
 * 그 결제 뒤(시계 차 5분 허용)에 시작한 같은 주기의 첫 주기 ACTIVE 구독이면 반영된 것으로 본다
 * (그 계정의 PENDING이 남아 있는 동안에는 갱신 청구·새 첫 결제가 선점되지 않으므로 다른 결제의 구독일 수 없다).
 */
export const isFirstPaymentApplied = (record: SubscriptionRecord | null, pending: PaymentRecord): boolean =>
  record !== null &&
  record.state.status === SubscriptionStatus.ACTIVE &&
  record.state.cycleIndex === 0 &&
  record.state.planInterval === pending.planInterval &&
  record.state.anchorAt >= pending.createdAt - CLOCK_SKEW_TOLERANCE_MS;
