import type { PaymentClaimResult } from './PaymentClaimResult.ts';
import type { PaymentKind } from './PaymentKind.ts';
import type { PaymentStatus } from './PaymentStatus.ts';
import type { PlanInterval } from './PlanInterval.ts';
import type { RenewalState } from './RenewalDecision.ts';
import type { SubscriptionWriteMode } from './SubscriptionWriteMode.ts';
import type { SubscriptionWriteResult } from './SubscriptionWriteResult.ts';

/** 구독 내용 (public.subscriptions 한 행의 상태·카드 열) */
export interface SubscriptionContent {
  userId: string;
  state: RenewalState;
  cardIssuerCode: string | null;
  cardNumberMasked: string | null;
}

/** 읽은 구독 행 (version은 compare-and-set 기대값으로 쓴다) */
export interface SubscriptionRecord extends SubscriptionContent {
  version: number;
}

/** 구독 쓰기 요청 */
export interface SubscriptionWrite {
  content: SubscriptionContent;
  /** 읽은 시점의 version. null이면 "행이 없을 때만 만든다"(PAYMENT 모드만) */
  expectedVersion: number | null;
  mode: SubscriptionWriteMode;
  /** RENEWAL_LEASE 모드의 점유 토큰 */
  lease?: string;
}

/** private.billing_customers 한 행. 빌링키는 응답·로그에 넣지 않는다 */
export interface CustomerRecord {
  customerKey: string;
  billingKey: string | null;
}

/** 갱신 스케줄러가 점유한 구독 한 건 (점유 시점의 고객 키·빌링키 포함) */
export interface RenewalCandidate {
  subscription: SubscriptionRecord;
  /** 점유 토큰 — RENEWAL_LEASE 쓰기·갱신 선점·점유 해제에 쓴다 */
  lease: string;
  customerKey: string | null;
  billingKey: string | null;
}

/** public.payments 한 행 */
export interface PaymentRecord {
  id: string;
  /** 계정이 지워졌으면 null (이 경우 목록 RPC가 돌려주지 않는다) */
  userId: string;
  orderId: string;
  kind: PaymentKind;
  planInterval: PlanInterval;
  amount: number;
  status: PaymentStatus;
  /** epoch ms */
  createdAt: number;
}

/** 첫 결제 선점 요청 */
export interface FirstPaymentClaimRequest {
  userId: string;
  customerKey: string;
  /** 주문번호 앞부분 (buildOrderIdPrefix) — 시도 번호는 DB가 잠금 안에서 정한다 */
  orderIdPrefix: string;
  planInterval: PlanInterval;
  amount: number;
}

export type FirstPaymentClaim =
  | {
      result: PaymentClaimResult.CLAIMED;
      orderId: string;
      /** 선점 시점의 구독 version (행이 없으면 null) */
      subscriptionVersion: number | null;
      /** 선점 시점에 저장돼 있던 빌링키 */
      previousBillingKey: string | null;
    }
  | { result: Exclude<PaymentClaimResult, PaymentClaimResult.CLAIMED> };

/** 갱신 청구 선점 요청 */
export interface RenewalPaymentClaimRequest {
  userId: string;
  lease: string;
  orderIdPrefix: string;
  planInterval: PlanInterval;
  amount: number;
}

export type RenewalPaymentClaim =
  | { result: PaymentClaimResult.CLAIMED; orderId: string }
  | { result: Exclude<PaymentClaimResult, PaymentClaimResult.CLAIMED> };

/** PENDING 결제를 닫을 때의 값 */
export interface PaymentSettlement {
  status: PaymentStatus.DONE | PaymentStatus.FAILED | PaymentStatus.NEEDS_REVIEW;
  paymentKey: string | null;
  approvedAt: string | null;
  receiptUrl: string | null;
  /** 포트원 오류 type·결제 상태 등 (메시지는 저장하지 않는다) */
  failureCode: string | null;
}

/**
 * 결제 Edge Function의 DB 접근 포트 (service_role 전용 RPC로 구현 — SupabaseBillingStore).
 * 모든 메서드는 DB 오류를 BillingStoreError로 던진다.
 */
export interface BillingStorePort {
  findSubscription: (userId: string) => Promise<SubscriptionRecord | null>;
  /** compare-and-set 쓰기 (SubscriptionWriteMode·SubscriptionWriteResult 참고) */
  writeSubscription: (write: SubscriptionWrite) => Promise<SubscriptionWriteResult>;
  findCustomer: (userId: string) => Promise<CustomerRecord | null>;
  /** 계정의 customerKey: 없으면 candidateKey로 만들고, 있으면 기존 값을 돌려준다(계정당 하나) */
  ensureCustomerKey: (userId: string, candidateKey: string) => Promise<string>;
  /** 빌링키를 바꾼다 (null이면 지운다) */
  setBillingKey: (userId: string, billingKey: string | null) => Promise<void>;
  /** 저장된 빌링키가 expected와 같을 때만 지운다 (그 사이 새로 발급된 키를 지우지 않게) */
  clearBillingKey: (userId: string, expectedBillingKey: string) => Promise<void>;
  findUserIdByBillingKey: (billingKey: string) => Promise<string | null>;
  /** 계정 단위 잠금 안에서 허용 조건 확인 + PENDING 선점 (원자적) */
  claimFirstPayment: (request: FirstPaymentClaimRequest) => Promise<FirstPaymentClaim>;
  /** 계정 단위 잠금 안에서 점유 확인 + PENDING 선점 (원자적) */
  claimRenewalPayment: (request: RenewalPaymentClaimRequest) => Promise<RenewalPaymentClaim>;
  /** PENDING인 결제만 닫는다. 닫은 결제의 id, 이미 닫혔으면 null */
  settlePayment: (orderId: string, settlement: PaymentSettlement) => Promise<string | null>;
  /** 계정의 PENDING 결제 (계정당 최대 하나) */
  findPendingPayment: (userId: string) => Promise<PaymentRecord | null>;
  /** createdBefore(epoch ms)보다 먼저 만들어진 PENDING 결제 (오래된 순, 최대 limit건) */
  listStalePendingPayments: (createdBefore: number, limit: number) => Promise<PaymentRecord[]>;
  /** 갱신 대상(청구 시각 도래 ACTIVE·PAST_DUE, 기간 끝난 CANCELED)을 최대 limit건 점유한다 (for update skip locked) */
  claimRenewals: (limit: number, leaseMs: number) => Promise<RenewalCandidate[]>;
  /** 점유를 푼다 (토큰이 같을 때만) */
  releaseRenewal: (userId: string, lease: string) => Promise<void>;
  /** 계정을 지운다 (딸린 행은 외래 키로 함께 지워진다 — F35). 지웠으면 true, 이미 없으면 false */
  deleteAccount: (userId: string) => Promise<boolean>;
}
