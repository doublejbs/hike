import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps, HandlerResult } from './BillingDeps.ts';
import { respondError, respondOk } from './BillingDeps.ts';
import { discardBillingKey } from './BillingPaymentSteps.ts';

/**
 * account-delete (F35): 로그인 사용자의 계정을 지운다.
 * - 결과 확인 전 결제가 있으면 UNKNOWN(잠시 뒤 다시) — 승인된 결제를 놓치지 않게.
 * - 저장된 빌링키가 있으면 포트원에서 먼저 지운다(실패해도 계속 — 구독 행이 함께 지워져 더 청구하지 않는다).
 * - auth.users 행을 지우면 계획·구독 등 딸린 행이 외래 키로 함께 지워지고, 결제 기록은 계정 연결만 끊긴다.
 */
export const deleteAccount = async (deps: BillingDeps, userId: string): Promise<HandlerResult> => {
  if ((await deps.store.findPendingPayment(userId)) !== null) {
    deps.log('account_delete_pending_exists');

    return respondError(BillingErrorCode.UNKNOWN);
  }

  const customer = await deps.store.findCustomer(userId);

  await discardBillingKey(deps, userId, customer?.billingKey ?? null);

  const isDeleted = await deps.store.deleteAccount(userId);

  deps.log(isDeleted ? 'account_deleted' : 'account_already_deleted');

  return respondOk();
};
