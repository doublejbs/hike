import { BillingErrorCode } from './BillingErrorCode.ts';
import { isValidCustomerKey } from './CustomerKeyRule.ts';
import { PlanInterval } from './PlanInterval.ts';
import { isRecord } from './TypeGuard.ts';

/** 요청 본문 최대 크기 (UTF-8 바이트) */
export const MAX_BODY_BYTES = 4096;

export interface RequestFailure {
  ok: false;
  code: BillingErrorCode;
}

export type JsonBodyResult = { ok: true; value: Record<string, unknown> } | RequestFailure;
export type PrepareRequestResult = { ok: true; interval: PlanInterval } | RequestFailure;
export type ConfirmRequestResult =
  { ok: true; billingKey: string; customerKey: string; interval: PlanInterval } | RequestFailure;

/** 빌링키 최대 길이 (billing_customers.billing_key 제약과 같다) */
const MAX_BILLING_KEY_LENGTH = 200;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
const KNOWN_INTERVALS = new Set<string>(Object.values(PlanInterval));
/** CORS 허용 목록에서 무시하는 항목 (정확히 일치하는 origin만 허용한다) */
const IGNORED_ORIGINS = new Set(['*', 'null']);

const INVALID_REQUEST: RequestFailure = { ok: false, code: BillingErrorCode.INVALID_REQUEST };

const isPlanInterval = (value: unknown): value is PlanInterval =>
  typeof value === 'string' && KNOWN_INTERVALS.has(value);

const isValidBillingKey = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length >= 1 &&
  value.length <= MAX_BILLING_KEY_LENGTH &&
  !CONTROL_CHARACTER_PATTERN.test(value);

/** 요청 본문 원문을 객체로. 4096바이트 초과·JSON 아님·객체 아님(배열·null 포함)은 INVALID_REQUEST */
export const readJsonBody = (text: string): JsonBodyResult => {
  // 글자 수가 바이트 수의 하한이므로 먼저 걸러 큰 입력의 인코딩을 피한다
  if (text.length > MAX_BODY_BYTES || new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return INVALID_REQUEST;
  }

  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return INVALID_REQUEST;
  }

  return isRecord(value) ? { ok: true, value } : INVALID_REQUEST;
};

/** billing-prepare 본문: `{ interval }`. 금액 등 다른 필드는 무시한다 */
export const parsePrepareRequest = (body: unknown): PrepareRequestResult => {
  if (!isRecord(body) || !isPlanInterval(body.interval)) {
    return INVALID_REQUEST;
  }

  return { ok: true, interval: body.interval };
};

/** billing-confirm 본문: `{ billingKey(1–200자, 결제창에서 받은 포트원 빌링키), customerKey(CustomerKeyRule), interval }` */
export const parseConfirmRequest = (body: unknown): ConfirmRequestResult => {
  if (!isRecord(body)) {
    return INVALID_REQUEST;
  }

  const { billingKey, customerKey, interval } = body;

  if (!isValidBillingKey(billingKey) || typeof customerKey !== 'string' || !isValidCustomerKey(customerKey)) {
    return INVALID_REQUEST;
  }

  if (!isPlanInterval(interval)) {
    return INVALID_REQUEST;
  }

  return { ok: true, billingKey, customerKey, interval };
};

/**
 * CORS 응답에 쓸 origin: 요청 Origin이 ALLOWED_ORIGINS(쉼표 목록, 항목 앞뒤 공백 무시)에 정확히(대소문자 포함) 있을 때만 그 값, 아니면 null.
 * `*`·`null` 항목은 무시한다.
 */
export const resolveCorsOrigin = (
  requestOrigin: string | null,
  allowedOriginsCsv: string | undefined,
): string | null => {
  if (requestOrigin === null || requestOrigin === '' || IGNORED_ORIGINS.has(requestOrigin)) {
    return null;
  }

  const allowed = (allowedOriginsCsv ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '' && !IGNORED_ORIGINS.has(origin));

  return allowed.includes(requestOrigin) ? requestOrigin : null;
};
