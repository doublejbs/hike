import type { BillingDeps } from './BillingDeps.ts';

/**
 * PENDING을 "응답을 못 받은 결제"로 보는 나이: 진행 중인 billing-confirm(포트원 조회·청구·결제 조회, 합 90초 제한)과
 * 겹치지 않게 충분히 기다린 뒤에만 조회·정리한다.
 */
export const PENDING_STALE_MS = 10 * 60 * 1000;
/**
 * 실행 시간 예산: 이 시간이 지나면 새 건을 시작하지 않고 남은 점유를 푼다(다음 실행이 이어서 처리).
 * Edge Function 실행 시간 제한 안에서 끝내기 위함 (청구 한 건이 최대 75초 — 청구 60초 + 결제 조회 15초).
 */
export const RENEWAL_TIME_BUDGET_MS = 60 * 1000;
/** 점유 유지 시간: 이 안에 끝내지 못하면(함수가 중간에 죽은 경우 등) 다음 실행이 다시 잡는다 */
export const RENEWAL_LEASE_MS = 10 * 60 * 1000;

/** 갱신 실행 한 번의 공유 값 (단계 함수들이 받는다) */
export interface RenewalContext {
  deps: BillingDeps;
  startedAt: number;
}

export const createRenewalContext = (deps: BillingDeps): RenewalContext => ({ deps, startedAt: deps.now() });

export const isOverBudget = (context: RenewalContext): boolean =>
  context.deps.now() - context.startedAt > RENEWAL_TIME_BUDGET_MS;
