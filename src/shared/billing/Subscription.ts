import { isRecord } from '../util/TypeGuard';
import type { PlanInterval } from './PlanInterval';
import { isPlanInterval } from './PlanIntervalGuard';
import { SubscriptionStatus } from './SubscriptionStatus';

/** 클라이언트가 읽는 구독 상태 (public.subscriptions 본인 행). 시각은 ISO 8601(UTC, toISOString) 문자열 */
export interface Subscription {
  planInterval: PlanInterval;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  /** 다음 청구 시각. 해지 예약·만료면 null */
  nextChargeAt: string | null;
  /** 카드 발급사 코드 (토스 card.issuerCode) */
  cardIssuerCode: string | null;
  /** 마스킹된 카드 번호 (토스 card.number) */
  cardNumberMasked: string | null;
}

/** timestamptz 문자열 최대 길이 (여유 있게) */
const MAX_TIMESTAMP_LENGTH = 64;
const MAX_CARD_TEXT_LENGTH = 32;
const KNOWN_STATUSES = new Set<string>(Object.values(SubscriptionStatus));

const isSubscriptionStatus = (value: unknown): value is SubscriptionStatus =>
  typeof value === 'string' && KNOWN_STATUSES.has(value);

/** 시각 문자열을 ISO(UTC)로 정규화한다. 문자열이 아니거나 해석할 수 없으면 null */
const normalizeTimestamp = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > MAX_TIMESTAMP_LENGTH) {
    return null;
  }

  const ms = Date.parse(value);

  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/** 카드 표시용 짧은 문자열. 아니면 null */
const readCardText = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_CARD_TEXT_LENGTH ? value : null;

/**
 * DB 행(snake_case)을 검증해 Subscription으로 바꾼다.
 * 주기·상태·기간이 잘못되면(기간 끝이 시작보다 앞서는 경우 포함) null — 호출자는 무료로 본다.
 * next_charge_at은 null이면 null, 값이 있는데 해석할 수 없으면 행 전체를 거부한다. 카드 열은 잘못되면 null로 둔다.
 */
export const parseSubscriptionRow = (row: unknown): Subscription | null => {
  if (!isRecord(row)) {
    return null;
  }

  const planInterval = row.plan_interval;
  const status = row.status;
  const currentPeriodStart = normalizeTimestamp(row.current_period_start);
  const currentPeriodEnd = normalizeTimestamp(row.current_period_end);

  if (
    !isPlanInterval(planInterval) ||
    !isSubscriptionStatus(status) ||
    currentPeriodStart === null ||
    currentPeriodEnd === null
  ) {
    return null;
  }

  if (Date.parse(currentPeriodEnd) < Date.parse(currentPeriodStart)) {
    return null;
  }

  const rawNextChargeAt = row.next_charge_at ?? null;
  const nextChargeAt = rawNextChargeAt === null ? null : normalizeTimestamp(rawNextChargeAt);

  if (rawNextChargeAt !== null && nextChargeAt === null) {
    return null;
  }

  return {
    planInterval,
    status,
    currentPeriodStart,
    currentPeriodEnd,
    nextChargeAt,
    cardIssuerCode: readCardText(row.card_issuer_code),
    cardNumberMasked: readCardText(row.card_number_masked),
  };
};
