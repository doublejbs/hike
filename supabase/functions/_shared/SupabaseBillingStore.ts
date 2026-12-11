import { BillingStoreError } from './BillingStoreError.ts';
import type {
  BillingStorePort,
  CustomerRecord,
  FirstPaymentClaim,
  FirstPaymentClaimRequest,
  PaymentRecord,
  PaymentSettlement,
  RenewalCandidate,
  RenewalPaymentClaim,
  RenewalPaymentClaimRequest,
  SubscriptionRecord,
  SubscriptionWrite,
} from './BillingStorePort.ts';
import { PaymentClaimResult } from './PaymentClaimResult.ts';
import { PaymentKind } from './PaymentKind.ts';
import { PaymentStatus } from './PaymentStatus.ts';
import { PlanInterval } from './PlanInterval.ts';
import type { RenewalState } from './RenewalDecision.ts';
import { SubscriptionStatus } from './SubscriptionStatus.ts';
import { SubscriptionWriteResult } from './SubscriptionWriteResult.ts';
import { isRecord } from './TypeGuard.ts';

/** supabase-js `rpc` 결과에서 쓰는 부분 (오류는 code만 본다 — message·details는 값이 섞일 수 있어 버린다) */
export interface RpcResult {
  data: unknown;
  error: { code?: string } | null;
}

/** service_role 클라이언트의 rpc 호출 (진입점이 supabase-js로 만들어 주입한다) */
export type RpcFn = (name: string, args: Record<string, unknown>) => Promise<RpcResult>;

/** 점유 시간은 초 단위로 넘긴다 (DB 함수가 60초 미만은 60초로 올린다) */
const MS_PER_SECOND = 1000;
const INVALID_ROW_CODE = 'INVALID_ROW';
const UNKNOWN_DB_CODE = 'UNKNOWN';

const invalidRow = (): BillingStoreError => new BillingStoreError(INVALID_ROW_CODE);

/** 문자열이 enum 값 중 하나인지 확인해 그 값으로 (아니면 INVALID_ROW) */
const readEnum = <T extends string>(values: Record<string, T>, value: unknown): T => {
  const known = Object.values(values);

  if (typeof value !== 'string' || !known.includes(value as T)) {
    throw invalidRow();
  }

  return value as T;
};

const readText = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw invalidRow();
  }

  return value;
};

const readNullableText = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const readInteger = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw invalidRow();
  }

  return value;
};

const readNullableInteger = (value: unknown): number | null =>
  value === null || value === undefined ? null : readInteger(value);

const readTime = (value: unknown): number => {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;

  if (!Number.isFinite(ms)) {
    throw invalidRow();
  }

  return ms;
};

const readNullableTime = (value: unknown): number | null =>
  value === null || value === undefined ? null : readTime(value);

/** setof/table 결과를 행 배열로 (null은 빈 배열) */
const readRows = (data: unknown): Record<string, unknown>[] => {
  if (data === null || data === undefined) {
    return [];
  }

  const rows = Array.isArray(data) ? data : [data];

  return rows.map((row) => {
    if (!isRecord(row)) {
      throw invalidRow();
    }

    return row;
  });
};

const readFirstRow = (data: unknown): Record<string, unknown> => {
  const first = readRows(data)[0];

  if (first === undefined) {
    throw invalidRow();
  }

  return first;
};

const readSubscriptionRow = (row: Record<string, unknown>): SubscriptionRecord => {
  const state: RenewalState = {
    status: readEnum(SubscriptionStatus, row.status),
    planInterval: readEnum(PlanInterval, row.plan_interval),
    anchorAt: readTime(row.anchor_at),
    cycleIndex: readInteger(row.cycle_index),
    currentPeriodStart: readTime(row.current_period_start),
    currentPeriodEnd: readTime(row.current_period_end),
    nextChargeAt: readNullableTime(row.next_charge_at),
    retryCount: readInteger(row.retry_count),
  };

  return {
    userId: readText(row.user_id),
    state,
    cardIssuerCode: readNullableText(row.card_issuer_code),
    cardNumberMasked: readNullableText(row.card_number_masked),
    version: readInteger(row.version),
  };
};

const readPaymentRow = (row: Record<string, unknown>): PaymentRecord => ({
  id: readText(row.id),
  userId: readText(row.user_id),
  orderId: readText(row.order_id),
  kind: readEnum(PaymentKind, row.kind),
  planInterval: readEnum(PlanInterval, row.plan_interval),
  amount: readInteger(row.amount),
  status: readEnum(PaymentStatus, row.status),
  createdAt: readTime(row.created_at),
});

const toIso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

/** 해석할 수 없는 시각은 넘기지 않는다 (timestamptz 변환 오류로 결제 기록을 잃지 않게) */
const toIsoOrNull = (text: string | null): string | null => {
  const ms = text === null ? Number.NaN : Date.parse(text);

  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/**
 * BillingStorePort의 Supabase 구현: 마이그레이션 0002의 service_role 전용 RPC(public.ridgeline_billing_*)만 부른다.
 * supabase-js에 직접 의존하지 않고 rpc 함수를 주입받아 vitest로 검사한다.
 */
export const createSupabaseBillingStore = (rpc: RpcFn): BillingStorePort => {
  const call = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const result = await rpc(name, args);

    if (result.error !== null) {
      throw new BillingStoreError(result.error.code ?? UNKNOWN_DB_CODE);
    }

    return result.data;
  };

  const findSubscription = async (userId: string): Promise<SubscriptionRecord | null> => {
    const first = readRows(await call('ridgeline_billing_find_subscription', { p_user_id: userId }))[0];

    return first === undefined ? null : readSubscriptionRow(first);
  };

  const writeSubscription = async (write: SubscriptionWrite): Promise<SubscriptionWriteResult> => {
    const { content } = write;
    const { state } = content;

    return readEnum(
      SubscriptionWriteResult,
      await call('ridgeline_billing_write_subscription', {
        p_user_id: content.userId,
        p_plan_interval: state.planInterval,
        p_status: state.status,
        p_anchor_at: toIso(state.anchorAt),
        p_cycle_index: state.cycleIndex,
        p_current_period_start: toIso(state.currentPeriodStart),
        p_current_period_end: toIso(state.currentPeriodEnd),
        p_next_charge_at: toIso(state.nextChargeAt),
        p_retry_count: state.retryCount,
        p_card_issuer_code: content.cardIssuerCode,
        p_card_number_masked: content.cardNumberMasked,
        p_expected_version: write.expectedVersion,
        p_mode: write.mode,
        p_lease: write.lease ?? null,
      }),
    );
  };

  const findCustomer = async (userId: string): Promise<CustomerRecord | null> => {
    const first = readRows(await call('ridgeline_billing_find_customer', { p_user_id: userId }))[0];

    if (first === undefined) {
      return null;
    }

    return { customerKey: readText(first.customer_key), billingKey: readNullableText(first.billing_key) };
  };

  const ensureCustomerKey = async (userId: string, candidateKey: string): Promise<string> =>
    readText(await call('ridgeline_billing_ensure_customer', { p_user_id: userId, p_customer_key: candidateKey }));

  const setBillingKey = async (userId: string, billingKey: string | null): Promise<void> => {
    await call('ridgeline_billing_set_billing_key', { p_user_id: userId, p_billing_key: billingKey });
  };

  const clearBillingKey = async (userId: string, expectedBillingKey: string): Promise<void> => {
    await call('ridgeline_billing_clear_billing_key', { p_user_id: userId, p_expected: expectedBillingKey });
  };

  const findUserIdByBillingKey = async (billingKey: string): Promise<string | null> =>
    readNullableText(await call('ridgeline_billing_find_user_by_billing_key', { p_billing_key: billingKey }));

  const claimFirstPayment = async (request: FirstPaymentClaimRequest): Promise<FirstPaymentClaim> => {
    const row = readFirstRow(
      await call('ridgeline_billing_claim_first_payment', {
        p_user_id: request.userId,
        p_customer_key: request.customerKey,
        p_order_prefix: request.orderIdPrefix,
        p_plan_interval: request.planInterval,
        p_amount: request.amount,
      }),
    );
    const result = readEnum(PaymentClaimResult, row.claim_result);

    if (result !== PaymentClaimResult.CLAIMED) {
      return { result };
    }

    return {
      result,
      orderId: readText(row.claimed_order_id),
      subscriptionVersion: readNullableInteger(row.subscription_version),
      previousBillingKey: readNullableText(row.previous_billing_key),
    };
  };

  const claimRenewalPayment = async (request: RenewalPaymentClaimRequest): Promise<RenewalPaymentClaim> => {
    const row = readFirstRow(
      await call('ridgeline_billing_claim_renewal_payment', {
        p_user_id: request.userId,
        p_lease: request.lease,
        p_order_prefix: request.orderIdPrefix,
        p_plan_interval: request.planInterval,
        p_amount: request.amount,
      }),
    );
    const result = readEnum(PaymentClaimResult, row.claim_result);

    return result === PaymentClaimResult.CLAIMED
      ? { result, orderId: readText(row.claimed_order_id) }
      : { result };
  };

  const settlePayment = async (orderId: string, settlement: PaymentSettlement): Promise<string | null> =>
    readNullableText(
      await call('ridgeline_billing_settle_payment', {
        p_order_id: orderId,
        p_status: settlement.status,
        p_payment_key: settlement.paymentKey,
        p_approved_at: toIsoOrNull(settlement.approvedAt),
        p_receipt_url: settlement.receiptUrl,
        p_failure_code: settlement.failureCode,
      }),
    );

  const findPendingPayment = async (userId: string): Promise<PaymentRecord | null> => {
    const first = readRows(await call('ridgeline_billing_find_pending_payment', { p_user_id: userId }))[0];

    return first === undefined ? null : readPaymentRow(first);
  };

  const listStalePendingPayments = async (createdBefore: number, limit: number): Promise<PaymentRecord[]> =>
    readRows(
      await call('ridgeline_billing_list_stale_pending_payments', {
        p_created_before: new Date(createdBefore).toISOString(),
        p_limit: limit,
      }),
    ).map(readPaymentRow);

  const claimRenewals = async (limit: number, leaseMs: number): Promise<RenewalCandidate[]> =>
    readRows(
      await call('ridgeline_billing_claim_renewals', {
        p_limit: limit,
        p_lease_seconds: Math.ceil(leaseMs / MS_PER_SECOND),
      }),
    ).map((row) => ({
      subscription: readSubscriptionRow(row),
      lease: readText(row.renewal_lease),
      customerKey: readNullableText(row.customer_key),
      billingKey: readNullableText(row.billing_key),
    }));

  const releaseRenewal = async (userId: string, lease: string): Promise<void> => {
    await call('ridgeline_billing_release_renewal', { p_user_id: userId, p_lease: lease });
  };

  const deleteAccount = async (userId: string): Promise<boolean> =>
    (await call('ridgeline_delete_account', { p_user_id: userId })) === true;

  return {
    findSubscription,
    writeSubscription,
    findCustomer,
    ensureCustomerKey,
    setBillingKey,
    clearBillingKey,
    findUserIdByBillingKey,
    claimFirstPayment,
    claimRenewalPayment,
    settlePayment,
    findPendingPayment,
    listStalePendingPayments,
    claimRenewals,
    releaseRenewal,
    deleteAccount,
  };
};
