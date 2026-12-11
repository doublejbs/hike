import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps, HandlerResult } from './BillingDeps.ts';
import { respondError, respondOk } from './BillingDeps.ts';
import { BillingStoreError } from './BillingStoreError.ts';
import type { RenewalCandidate } from './BillingStorePort.ts';
import { RenewalAction } from './RenewalAction.ts';
import { chargeCandidate } from './RenewalChargeSteps.ts';
import { RENEWAL_LEASE_MS, createRenewalContext, isOverBudget } from './RenewalContext.ts';
import type { RenewalContext } from './RenewalContext.ts';
import { decideRenewal } from './RenewalDecision.ts';
import { RenewalItemResult } from './RenewalItemResult.ts';
import { resolveStalePendings } from './RenewalPendingSteps.ts';
import { expireCandidate, releaseCandidate } from './RenewalWriteSteps.ts';

/** 한 번에 점유하는 구독 수 상한 (스펙: 최대 50건) */
const RENEWAL_BATCH_SIZE = 50;

/** billing-renew 응답 요약 (건수만). claimed 외에는 한 건이 정확히 한 칸에 들어간다 */
interface RenewalSummary {
  claimed: number;
  charged: number;
  failed: number;
  expired: number;
  resolved: number;
  needsReview: number;
  skipped: number;
}

const SUMMARY_FIELDS: Record<RenewalItemResult, Exclude<keyof RenewalSummary, 'claimed'>> = {
  [RenewalItemResult.CHARGED]: 'charged',
  [RenewalItemResult.FAILED]: 'failed',
  [RenewalItemResult.EXPIRED]: 'expired',
  [RenewalItemResult.RESOLVED]: 'resolved',
  [RenewalItemResult.NEEDS_REVIEW]: 'needsReview',
  [RenewalItemResult.SKIPPED]: 'skipped',
};

const summarize = (claimed: number, results: RenewalItemResult[]): RenewalSummary => {
  const summary: RenewalSummary = { claimed, charged: 0, failed: 0, expired: 0, resolved: 0, needsReview: 0, skipped: 0 };

  for (const result of results) {
    summary[SUMMARY_FIELDS[result]] += 1;
  }

  return summary;
};

const processCandidate = async (context: RenewalContext, candidate: RenewalCandidate): Promise<RenewalItemResult> => {
  const action = decideRenewal(candidate.subscription.state, context.deps.now());

  if (action === RenewalAction.EXPIRE) {
    return await expireCandidate(context, candidate);
  }

  if (action === RenewalAction.CHARGE) {
    return await chargeCandidate(context, candidate);
  }

  return await releaseCandidate(context, candidate);
};

/**
 * 갱신 스케줄러 (billing-renew).
 * 1. 오래된 PENDING 정리 (RenewalPendingSteps.resolveStalePendings).
 * 2. 갱신 대상 점유(최대 50건, for update skip locked + 점유 토큰) → decideRenewal:
 *    EXPIRE(EXPIRED·빌링키 삭제) / CHARGE(RenewalChargeSteps) / SKIP(점유 해제).
 *    구독은 점유 토큰·version이 그대로일 때만 쓰고(compare-and-set) 그 뒤에 결제를 닫는다.
 * 3. 실행 시간 예산(60초)을 넘기면 새 건을 시작하지 않고 남은 점유를 푼다.
 * 단계 함수는 건마다 RenewalItemResult를 돌려주고, 요약은 여기서만 센다.
 */
export const runRenewal = async (deps: BillingDeps): Promise<HandlerResult> => {
  if (!deps.isProviderConfigured) {
    // 키 없이 청구하면 모두 실패로 처리되어 구독이 만료되므로 아무것도 하지 않는다
    return respondError(BillingErrorCode.NOT_CONFIGURED);
  }

  const context = createRenewalContext(deps);
  const results = await resolveStalePendings(context);
  const candidates = isOverBudget(context) ? [] : await deps.store.claimRenewals(RENEWAL_BATCH_SIZE, RENEWAL_LEASE_MS);

  for (const candidate of candidates) {
    if (isOverBudget(context)) {
      results.push(await releaseCandidate(context, candidate));
      continue;
    }

    try {
      results.push(await processCandidate(context, candidate));
    } catch (error) {
      // 한 건의 DB 오류로 나머지를 멈추지 않는다. 점유는 만료되면 다음 실행이 다시 잡는다
      deps.log('renewal_item_failed', { code: error instanceof BillingStoreError ? error.code : 'UNKNOWN' });
      results.push(RenewalItemResult.SKIPPED);
    }
  }

  return respondOk({ ...summarize(candidates.length, results) });
};
