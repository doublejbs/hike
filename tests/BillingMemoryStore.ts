import { BillingStoreError } from '../supabase/functions/_shared/BillingStoreError.ts';
import type {
  BillingStorePort,
  CustomerRecord,
  PaymentRecord,
  PaymentSettlement,
  RenewalCandidate,
  SubscriptionContent,
  SubscriptionWrite,
} from '../supabase/functions/_shared/BillingStorePort.ts';
import { PaymentClaimResult } from '../supabase/functions/_shared/PaymentClaimResult.ts';
import { PaymentKind } from '../supabase/functions/_shared/PaymentKind.ts';
import { PaymentStatus } from '../supabase/functions/_shared/PaymentStatus.ts';
import type { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';
import { SubscriptionStatus } from '../supabase/functions/_shared/SubscriptionStatus.ts';
import { SubscriptionWriteMode } from '../supabase/functions/_shared/SubscriptionWriteMode.ts';
import { SubscriptionWriteResult } from '../supabase/functions/_shared/SubscriptionWriteResult.ts';

// 결제 서버 테스트용 메모리 저장소: 마이그레이션 0002의 RPC 의미(compare-and-set·점유·계정 단위 선점)를 흉내 낸다.

export interface StoredPayment extends PaymentRecord {
  settlement: PaymentSettlement | null;
}

export interface StoredSubscription extends SubscriptionContent {
  version: number;
  lease: string | null;
  leaseUntil: number | null;
}

export interface MemoryHooks {
  /** writeSubscription이 행을 읽기 전에 한 번 끼어든다 (경합 재현용) */
  beforeWrite: ((write: SubscriptionWrite) => Promise<void>) | null;
}

const isStartable = (row: StoredSubscription | undefined, now: number): boolean =>
  row === undefined ||
  row.state.status === SubscriptionStatus.EXPIRED ||
  (row.state.status === SubscriptionStatus.CANCELED && now >= row.state.currentPeriodEnd);

/** DB(마이그레이션 0002의 RPC) 의미를 흉내 내는 메모리 저장소. 각 RPC는 한 트랜잭션처럼 중간에 끊기지 않는다 */
export const createMemoryStore = (clock: () => number) => {
  const subscriptions = new Map<string, StoredSubscription>();
  const customers = new Map<string, CustomerRecord>();
  const payments: StoredPayment[] = [];
  const deletedUsers = new Set<string>();
  const hooks: MemoryHooks = { beforeWrite: null };
  let leaseSequence = 0;
  let paymentSequence = 0;

  const isLeaseActive = (row: StoredSubscription): boolean => row.leaseUntil !== null && row.leaseUntil > clock();
  const hasPending = (userId: string): boolean =>
    payments.some((row) => row.userId === userId && row.status === PaymentStatus.PENDING);

  const toRecord = (row: StoredSubscription) => ({
    userId: row.userId,
    state: { ...row.state },
    cardIssuerCode: row.cardIssuerCode,
    cardNumberMasked: row.cardNumberMasked,
    version: row.version,
  });

  const insertPending = (userId: string, prefix: string, kind: PaymentKind, interval: PlanInterval, amount: number) => {
    const attempt = payments.filter((row) => row.orderId.startsWith(prefix)).length;

    if (attempt > 9) {
      return null;
    }

    paymentSequence += 1;

    const orderId = `${prefix}${attempt}`;

    payments.push({
      id: `payment-${paymentSequence}`,
      userId,
      orderId,
      kind,
      planInterval: interval,
      amount,
      status: PaymentStatus.PENDING,
      createdAt: clock(),
      settlement: null,
    });

    return orderId;
  };

  const writeSubscription = async (write: SubscriptionWrite): Promise<SubscriptionWriteResult> => {
    const hook = hooks.beforeWrite;

    if (hook !== null) {
      hooks.beforeWrite = null;
      await hook(write);
    }

    const { content, expectedVersion, mode } = write;
    const existing = subscriptions.get(content.userId);

    if (expectedVersion === null) {
      if (mode !== SubscriptionWriteMode.PAYMENT) {
        throw new BillingStoreError('22023');
      }

      if (existing !== undefined) {
        return SubscriptionWriteResult.CONFLICT;
      }

      subscriptions.set(content.userId, { ...content, state: { ...content.state }, version: 1, lease: null, leaseUntil: null });

      return SubscriptionWriteResult.APPLIED;
    }

    if (existing === undefined || existing.version !== expectedVersion) {
      return SubscriptionWriteResult.CONFLICT;
    }

    if (mode === SubscriptionWriteMode.RENEWAL_LEASE && (write.lease === undefined || existing.lease !== write.lease)) {
      return SubscriptionWriteResult.CONFLICT;
    }

    if (mode === SubscriptionWriteMode.REQUEST && isLeaseActive(existing)) {
      return SubscriptionWriteResult.LEASED;
    }

    const isPayment = mode === SubscriptionWriteMode.PAYMENT;
    const isRequest = mode === SubscriptionWriteMode.REQUEST;

    subscriptions.set(content.userId, {
      userId: content.userId,
      state: { ...content.state },
      cardIssuerCode: isPayment ? content.cardIssuerCode : (content.cardIssuerCode ?? existing.cardIssuerCode),
      cardNumberMasked: isPayment ? content.cardNumberMasked : (content.cardNumberMasked ?? existing.cardNumberMasked),
      version: existing.version + 1,
      lease: isRequest ? existing.lease : null,
      leaseUntil: isRequest ? existing.leaseUntil : null,
    });

    return SubscriptionWriteResult.APPLIED;
  };

  const store: BillingStorePort = {
    findSubscription: async (userId) => {
      const row = subscriptions.get(userId);

      return row === undefined ? null : toRecord(row);
    },
    writeSubscription,
    findCustomer: async (userId) => {
      const row = customers.get(userId);

      return row === undefined ? null : { ...row };
    },
    ensureCustomerKey: async (userId, candidateKey) => {
      const existing = customers.get(userId);

      if (existing !== undefined) {
        return existing.customerKey;
      }

      customers.set(userId, { customerKey: candidateKey, billingKey: null });

      return candidateKey;
    },
    setBillingKey: async (userId, billingKey) => {
      const row = customers.get(userId);

      if (row !== undefined) {
        row.billingKey = billingKey;
      }
    },
    clearBillingKey: async (userId, expected) => {
      const row = customers.get(userId);

      if (row !== undefined && row.billingKey === expected) {
        row.billingKey = null;
      }
    },
    findUserIdByBillingKey: async (billingKey) => {
      for (const [userId, row] of customers) {
        if (row.billingKey === billingKey) {
          return userId;
        }
      }

      return null;
    },
    claimFirstPayment: async (request) => {
      const customer = customers.get(request.userId);

      if (customer === undefined || customer.customerKey !== request.customerKey) {
        return { result: PaymentClaimResult.CUSTOMER_KEY_MISMATCH };
      }

      const subscription = subscriptions.get(request.userId);

      if (!isStartable(subscription, clock())) {
        return { result: PaymentClaimResult.ALREADY_SUBSCRIBED };
      }

      if (hasPending(request.userId)) {
        return { result: PaymentClaimResult.PAYMENT_IN_PROGRESS };
      }

      const orderId = insertPending(
        request.userId,
        request.orderIdPrefix,
        PaymentKind.FIRST,
        request.planInterval,
        request.amount,
      );

      if (orderId === null) {
        return { result: PaymentClaimResult.ATTEMPTS_EXHAUSTED };
      }

      return {
        result: PaymentClaimResult.CLAIMED,
        orderId,
        subscriptionVersion: subscription?.version ?? null,
        previousBillingKey: customer.billingKey,
      };
    },
    claimRenewalPayment: async (request) => {
      if (subscriptions.get(request.userId)?.lease !== request.lease) {
        return { result: PaymentClaimResult.LEASE_LOST };
      }

      if (hasPending(request.userId)) {
        return { result: PaymentClaimResult.PAYMENT_IN_PROGRESS };
      }

      const orderId = insertPending(
        request.userId,
        request.orderIdPrefix,
        PaymentKind.RENEWAL,
        request.planInterval,
        request.amount,
      );

      return orderId === null
        ? { result: PaymentClaimResult.ATTEMPTS_EXHAUSTED }
        : { result: PaymentClaimResult.CLAIMED, orderId };
    },
    settlePayment: async (orderId, settlement) => {
      const row = payments.find((payment) => payment.orderId === orderId);

      if (row === undefined || row.status !== PaymentStatus.PENDING) {
        return null;
      }

      row.status = settlement.status;
      row.settlement = settlement;

      return row.id;
    },
    findPendingPayment: async (userId) =>
      payments.find((row) => row.userId === userId && row.status === PaymentStatus.PENDING) ?? null,
    listStalePendingPayments: async (createdBefore, limit) =>
      payments.filter((row) => row.status === PaymentStatus.PENDING && row.createdAt < createdBefore).slice(0, limit),
    claimRenewals: async (limit, leaseMs) => {
      const now = clock();
      const claimed: RenewalCandidate[] = [];

      leaseSequence += 1;

      const lease = `lease-${leaseSequence}`;

      for (const row of subscriptions.values()) {
        const { state } = row;
        const isDue =
          ((state.status === SubscriptionStatus.ACTIVE || state.status === SubscriptionStatus.PAST_DUE) &&
            state.nextChargeAt !== null &&
            state.nextChargeAt <= now) ||
          (state.status === SubscriptionStatus.CANCELED && state.currentPeriodEnd <= now);

        // claim_renewals는 첫 결제 PENDING이 있는 계정을 고르지 않는다
        const hasFirstPending = payments.some(
          (payment) =>
            payment.userId === row.userId && payment.status === PaymentStatus.PENDING && payment.kind === PaymentKind.FIRST,
        );

        if (!isDue || isLeaseActive(row) || hasFirstPending || claimed.length >= limit) {
          continue;
        }

        row.lease = lease;
        row.leaseUntil = now + leaseMs;

        const customer = customers.get(row.userId);

        claimed.push({
          subscription: toRecord(row),
          lease,
          customerKey: customer?.customerKey ?? null,
          billingKey: customer?.billingKey ?? null,
        });
      }

      return claimed;
    },
    releaseRenewal: async (userId, lease) => {
      const row = subscriptions.get(userId);

      if (row !== undefined && row.lease === lease) {
        row.lease = null;
        row.leaseUntil = null;
      }
    },
    deleteAccount: async (userId) => {
      // DB와 같이: 구독·고객 정보는 함께 지우고 결제 기록은 계정 연결만 끊는다
      const existed = !deletedUsers.has(userId);

      deletedUsers.add(userId);
      subscriptions.delete(userId);
      customers.delete(userId);

      return existed;
    },
  };

  return { store, subscriptions, customers, payments, hooks, deletedUsers };
};
