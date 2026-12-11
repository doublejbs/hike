import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingDeps, HandlerResult } from './BillingDeps.ts';
import { respondError, respondOk } from './BillingDeps.ts';
import { discardBillingKey } from './BillingPaymentSteps.ts';
import { parsePrepareRequest } from './BillingRequestValidator.ts';
import { canStartSubscription } from './RenewalDecision.ts';
import { SubscriptionStatus } from './SubscriptionStatus.ts';
import { updateSubscription } from './SubscriptionUpdate.ts';
import { UpdateDecisionKind } from './UpdateDecisionKind.ts';
import { UpdateOutcomeKind } from './UpdateOutcomeKind.ts';
import { verifyPortOneWebhookSignature } from './PortOneWebhookSignature.ts';
import { isRecord } from './TypeGuard.ts';

/** 웹훅에서 처리하는 이벤트 (포트원 V2 웹훅 type) */
const BILLING_KEY_DELETED_EVENT = 'BillingKey.Deleted';
const MAX_BILLING_KEY_LENGTH = 200;

const NOT_SUBSCRIBED = respondError(BillingErrorCode.NOT_SUBSCRIBED);
const STOP_NOT_SUBSCRIBED = { kind: UpdateDecisionKind.STOP, result: NOT_SUBSCRIBED } as const;

/**
 * billing-prepare: `{ interval }` → `{ customerKey }`.
 * 새 구독 허용 조건(구독 없음·EXPIRED·기간이 끝난 CANCELED)이 아니면 ALREADY_SUBSCRIBED.
 * customerKey는 계정당 하나(없으면 무작위 UUID로 만든다).
 */
export const prepareBilling = async (deps: BillingDeps, userId: string, body: unknown): Promise<HandlerResult> => {
  const request = parsePrepareRequest(body);

  if (!request.ok) {
    return respondError(request.code);
  }

  if (!deps.isProviderConfigured) {
    return respondError(BillingErrorCode.NOT_CONFIGURED);
  }

  const subscription = await deps.store.findSubscription(userId);

  if (!canStartSubscription(subscription?.state ?? null, deps.now())) {
    return respondError(BillingErrorCode.ALREADY_SUBSCRIBED);
  }

  const customerKey = await deps.store.ensureCustomerKey(userId, deps.createUuid());

  return respondOk({ customerKey });
};

/**
 * billing-cancel: ACTIVE → CANCELED(기간 끝까지 사용, 다음 청구 없음). PAST_DUE → 바로 EXPIRED·빌링키 삭제.
 * 유예와 관계없이 ACTIVE·PAST_DUE면 할 수 있고, 그 밖(구독 없음·CANCELED·EXPIRED)은 NOT_SUBSCRIBED.
 * 결과 확인 전 결제가 있거나 갱신 처리 중이면 UNKNOWN(잠시 뒤 다시). 버전이 바뀌면 다시 읽어 판단한다.
 */
export const cancelBilling = async (deps: BillingDeps, userId: string): Promise<HandlerResult> => {
  if ((await deps.store.findPendingPayment(userId)) !== null) {
    deps.log('cancel_pending_exists');

    return respondError(BillingErrorCode.UNKNOWN);
  }

  // PAST_DUE 해지로 지울 빌링키는 쓰기 전에 읽어 둔다 (쓴 뒤 다시 읽으면 그 사이 저장된 다른 키를 지울 수 있다)
  const customer = await deps.store.findCustomer(userId);
  const outcome = await updateSubscription(deps, userId, (record) => {
    const status = record?.state.status;

    if (record === null || (status !== SubscriptionStatus.ACTIVE && status !== SubscriptionStatus.PAST_DUE)) {
      return STOP_NOT_SUBSCRIBED;
    }

    const nextStatus = status === SubscriptionStatus.PAST_DUE ? SubscriptionStatus.EXPIRED : SubscriptionStatus.CANCELED;

    return {
      kind: UpdateDecisionKind.WRITE,
      content: { ...record, state: { ...record.state, status: nextStatus, nextChargeAt: null } },
    };
  });

  if (outcome.kind === UpdateOutcomeKind.STOPPED) {
    return outcome.result;
  }

  if (outcome.kind === UpdateOutcomeKind.WRITTEN && outcome.written.state.status === SubscriptionStatus.EXPIRED) {
    await discardBillingKey(deps, userId, customer?.billingKey ?? null);
  }

  return respondOk();
};

/**
 * billing-resume: 기간이 남은 CANCELED → ACTIVE(다음 청구 = 기간 끝).
 * 빌링키가 없으면(웹훅으로 삭제됨) 다시 청구할 수 없으므로 NOT_SUBSCRIBED — 기간이 끝난 뒤 새로 구독한다.
 */
export const resumeBilling = async (deps: BillingDeps, userId: string): Promise<HandlerResult> => {
  const customer = await deps.store.findCustomer(userId);

  if (customer === null || customer.billingKey === null) {
    return NOT_SUBSCRIBED;
  }

  const outcome = await updateSubscription(deps, userId, (record) => {
    if (
      record === null ||
      record.state.status !== SubscriptionStatus.CANCELED ||
      deps.now() >= record.state.currentPeriodEnd
    ) {
      return STOP_NOT_SUBSCRIBED;
    }

    return {
      kind: UpdateDecisionKind.WRITE,
      content: {
        ...record,
        state: {
          ...record.state,
          status: SubscriptionStatus.ACTIVE,
          nextChargeAt: record.state.currentPeriodEnd,
          retryCount: 0,
        },
      },
    };
  });

  return outcome.kind === UpdateOutcomeKind.STOPPED ? outcome.result : respondOk();
};

export interface WebhookInput {
  /** 요청 본문 원문 (서명 검증에 그대로 쓴다) */
  payload: string;
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
  /** PORTONE_WEBHOOK_SECRET */
  secret: string;
}

/** 서명 검증이 끝난 본문에서 BillingKey.Deleted의 빌링키를 꺼낸다. 다른 이벤트·형식이면 null */
const readDeletedBillingKey = (event: unknown): string | null => {
  if (!isRecord(event) || event.type !== BILLING_KEY_DELETED_EVENT || !isRecord(event.data)) {
    return null;
  }

  const billingKey = event.data.billingKey;

  return typeof billingKey === 'string' && billingKey !== '' && billingKey.length <= MAX_BILLING_KEY_LENGTH
    ? billingKey
    : null;
};

/**
 * billing-webhook: Standard Webhooks 서명(webhook-id·webhook-timestamp·원문 본문, 5분 안)을 검증한 뒤에만 JSON을 해석한다.
 * 검증 실패·시크릿 형식 오류는 401. 본문이 JSON이 아니거나 type이 없으면 200으로 무시한다.
 * BillingKey.Deleted만 처리: 그 빌링키의 구독이 ACTIVE·PAST_DUE면 기간이 남았을 때 CANCELED, 아니면 EXPIRED로 바꾸고
 * (다음 청구 없음) 저장된 빌링키를 지운다. 다른 이벤트(Transaction.* 등)·모르는 빌링키는 200으로 무시한다
 * (우리가 직접 지운 빌링키의 웹훅도 저장값이 이미 없으므로 무시된다).
 * 그 계정에 결과 확인 전 결제가 있거나 갱신 처리 중·쓰기 충돌이면 500 — 포트원이 다시 보낸다.
 */
export const handlePaymentWebhook = async (deps: BillingDeps, input: WebhookInput): Promise<HandlerResult> => {
  const isVerified = await verifyPortOneWebhookSignature({
    payload: input.payload,
    webhookId: input.webhookId,
    webhookTimestamp: input.webhookTimestamp,
    webhookSignature: input.webhookSignature,
    secret: input.secret,
    nowMs: deps.now(),
  });

  if (!isVerified) {
    deps.log('webhook_signature_rejected');

    return respondError(BillingErrorCode.UNAUTHORIZED);
  }

  let event: unknown;

  try {
    event = JSON.parse(input.payload);
  } catch {
    // 서명은 맞지만 해석할 수 없는 본문 — 재전송해도 같으므로 받아 두고 무시한다
    return respondOk();
  }

  const billingKey = readDeletedBillingKey(event);
  const userId = billingKey === null ? null : await deps.store.findUserIdByBillingKey(billingKey);

  if (billingKey === null || userId === null) {
    return respondOk();
  }

  if ((await deps.store.findPendingPayment(userId)) !== null) {
    deps.log('webhook_pending_exists');

    return respondError(BillingErrorCode.UNKNOWN);
  }

  const outcome = await updateSubscription(deps, userId, (record) => {
    const status = record?.state.status;

    if (record === null || (status !== SubscriptionStatus.ACTIVE && status !== SubscriptionStatus.PAST_DUE)) {
      return { kind: UpdateDecisionKind.SKIP };
    }

    const nextStatus =
      deps.now() < record.state.currentPeriodEnd ? SubscriptionStatus.CANCELED : SubscriptionStatus.EXPIRED;

    return {
      kind: UpdateDecisionKind.WRITE,
      content: { ...record, state: { ...record.state, status: nextStatus, nextChargeAt: null } },
    };
  });

  if (outcome.kind === UpdateOutcomeKind.STOPPED) {
    return outcome.result;
  }

  await deps.store.clearBillingKey(userId, billingKey);
  deps.log('webhook_billing_deleted');

  return respondOk();
};
