import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps, HandlerResult } from './BillingDeps.ts';
import { respondError } from './BillingDeps.ts';
import type { SubscriptionContent, SubscriptionRecord } from './BillingStorePort.ts';
import { SubscriptionWriteMode } from './SubscriptionWriteMode.ts';
import { SubscriptionWriteResult } from './SubscriptionWriteResult.ts';
import { UpdateDecisionKind } from './UpdateDecisionKind.ts';
import { UpdateOutcomeKind } from './UpdateOutcomeKind.ts';

/** 구독 compare-and-set 쓰기에서 충돌 시 다시 읽어 판단하는 횟수 (첫 시도 포함) — 요청 쓰기·첫 구독 쓰기 공용 */
export const MAX_SUBSCRIPTION_WRITE_ATTEMPTS = 3;

/** 읽은 구독으로 무엇을 할지 */
export type UpdateDecision =
  | { kind: UpdateDecisionKind.WRITE; content: SubscriptionContent }
  | { kind: UpdateDecisionKind.SKIP }
  | { kind: UpdateDecisionKind.STOP; result: HandlerResult };

export type UpdateOutcome =
  | { kind: UpdateOutcomeKind.WRITTEN; written: SubscriptionContent }
  | { kind: UpdateOutcomeKind.SKIPPED }
  | { kind: UpdateOutcomeKind.STOPPED; result: HandlerResult };

const UNKNOWN_STOP: UpdateOutcome = { kind: UpdateOutcomeKind.STOPPED, result: respondError(BillingErrorCode.UNKNOWN) };

/**
 * 사용자 요청·웹훅의 구독 쓰기(REQUEST 모드): 읽기 → decide → 읽은 version으로 compare-and-set.
 * 버전이 바뀌었으면(그 사이 갱신 결과 등이 반영됨) 다시 읽어 decide부터 다시 한다 — 방금 반영된 결과를 덮어쓰지 않는다.
 * 갱신 스케줄러가 점유 중이거나 충돌이 계속되면 UNKNOWN(500)으로 끝낸다.
 * 행이 없는데 WRITE를 고르면 프로그래밍 오류로 보고 던진다(REQUEST 쓰기는 행을 만들지 않는다).
 */
export const updateSubscription = async (
  deps: BillingDeps,
  userId: string,
  decide: (record: SubscriptionRecord | null) => UpdateDecision,
): Promise<UpdateOutcome> => {
  for (let attempt = 0; attempt < MAX_SUBSCRIPTION_WRITE_ATTEMPTS; attempt += 1) {
    const record = await deps.store.findSubscription(userId);
    const decision = decide(record);

    if (decision.kind === UpdateDecisionKind.STOP) {
      return { kind: UpdateOutcomeKind.STOPPED, result: decision.result };
    }

    if (decision.kind === UpdateDecisionKind.SKIP) {
      return { kind: UpdateOutcomeKind.SKIPPED };
    }

    if (record === null) {
      throw new Error('구독 행이 없는데 쓰기 결정이 왔습니다.');
    }

    const result = await deps.store.writeSubscription({
      content: decision.content,
      expectedVersion: record.version,
      mode: SubscriptionWriteMode.REQUEST,
    });

    if (result === SubscriptionWriteResult.APPLIED) {
      return { kind: UpdateOutcomeKind.WRITTEN, written: decision.content };
    }

    if (result === SubscriptionWriteResult.LEASED) {
      deps.log('subscription_write_leased');

      return UNKNOWN_STOP;
    }
  }

  deps.log('subscription_write_conflict');

  return UNKNOWN_STOP;
};
