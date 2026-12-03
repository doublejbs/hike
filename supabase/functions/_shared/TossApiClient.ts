import { BillingErrorCode } from './BillingErrorCode.ts';
import { isValidOrderId } from './BillingOrderId.ts';
import { isValidCustomerKey } from './CustomerKeyRule.ts';
import { isRecord } from './TypeGuard.ts';

export const DEFAULT_TOSS_BASE_URL = 'https://api.tosspayments.com';
/**
 * 호출 제한 시간. 토스 문서는 자동결제 승인에 최대 60초가 걸릴 수 있다고 안내한다.
 * billing-confirm은 발급·청구 두 번을 부르므로 호출당 60초로 해야 Edge Function 실행 한도(150초) 안에 끝난다.
 */
export const DEFAULT_TOSS_TIMEOUT_MS = 60000;
/** 응답을 받지 못함(타임아웃·네트워크 오류) — 결제 결과 불명 */
export const TOSS_NETWORK_CODE = 'NETWORK';
/** 2xx 응답인데 본문을 해석·검증할 수 없음 — 결제 결과 불명 */
export const TOSS_INVALID_RESPONSE_CODE = 'INVALID_RESPONSE';
/** 오류 응답에 형식에 맞는 code가 없음 */
const TOSS_UNKNOWN_ERROR_CODE = 'UNKNOWN_ERROR';

/** 시크릿 키가 설정되지 않음 (호출하지 않음) */
export const TOSS_NOT_CONFIGURED_CODE = 'NOT_CONFIGURED';
/** 입력이 잘못됨 (호출하지 않음) */
const TOSS_INVALID_REQUEST_CODE = 'INVALID_REQUEST';
/** 승인 응답의 상태가 DONE이 아님 */
const TOSS_NOT_DONE_CODE = 'PAYMENT_NOT_DONE';

/** 승인 응답의 금액이 요청 금액과 다름 */
export const TOSS_AMOUNT_MISMATCH_CODE = 'AMOUNT_MISMATCH';
/** 같은 멱등키의 첫 요청이 아직 처리 중 (토스 409) — 결과 불명 */
const TOSS_IDEMPOTENT_PROCESSING_CODE = 'IDEMPOTENT_REQUEST_PROCESSING';

/** 토스 결제 상태: 승인 완료 */
export const TOSS_PAYMENT_DONE = 'DONE';

/** 주입하는 fetch (전역 fetch와 같은 모양) */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface TossApiClientOptions {
  /** TOSS_SECRET_KEY (test_sk_·live_sk_). 결과·오류·로그에 넣지 않는다 */
  secretKey: string;
  fetchFn: FetchFn;
  timeoutMs?: number;
  baseUrl?: string;
}

/** 실패 결과. code는 토스 오류 코드 또는 위 TOSS_*_CODE. httpStatus는 응답을 받지 못했거나 호출 전에 거부하면 null */
export interface TossFailure {
  ok: false;
  code: string;
  httpStatus: number | null;
}

export interface TossBillingKey {
  /** 빌링키. private.billing_customers에만 저장하고 결과 외의 곳(로그·응답)에 넣지 않는다 */
  billingKey: string;
  cardIssuerCode: string | null;
  cardNumberMasked: string | null;
}

/** 결제 응답에서 꺼내는 필드 */
export interface TossPayment {
  paymentKey: string;
  /** 토스 결제 상태 원문 (DONE·ABORTED·EXPIRED 등) */
  status: string;
  approvedAt: string | null;
  totalAmount: number;
  receiptUrl: string | null;
  cardIssuerCode: string | null;
  cardNumberMasked: string | null;
}

export type IssueBillingKeyResult = { ok: true; billing: TossBillingKey } | TossFailure;
/** 승인은 됐지만 금액이 요청과 다름 — 호출자가 paymentKey를 기록하고 운영자 확인(NEEDS_REVIEW)으로 넘길 수 있게 결제를 담는다 */
export interface AmountMismatchFailure extends TossFailure {
  approvedPayment: TossPayment;
}

export type ChargeBillingResult = { ok: true; payment: TossPayment } | TossFailure | AmountMismatchFailure;

/** 금액 불일치 승인인지 (승인된 결제가 함께 온 실패) */
export const isAmountMismatch = (result: ChargeBillingResult): result is AmountMismatchFailure =>
  !result.ok && 'approvedPayment' in result;
export type DeleteBillingKeyResult = { ok: true } | TossFailure;
/** payment가 null이면 그 주문번호의 결제가 없다(404) */
export type FindPaymentResult = { ok: true; payment: TossPayment | null } | TossFailure;

export interface IssueBillingKeyRequest {
  authKey: string;
  customerKey: string;
  /** 토스 Idempotency-Key 헤더 (1–300자, 15일 유효). 같은 키로 다시 보내면 토스가 첫 응답을 그대로 돌려준다 */
  idempotencyKey?: string;
}

export interface ChargeBillingRequest {
  billingKey: string;
  customerKey: string;
  /** 원 단위 양의 정수 (서버 BillingPricing 값) */
  amount: number;
  orderId: string;
  orderName: string;
  customerEmail?: string;
  /** 토스 Idempotency-Key 헤더 (1–300자). 주문번호 기반의 결정적 값을 쓴다 */
  idempotencyKey?: string;
}

export interface TossApiClient {
  issueBillingKey: (request: IssueBillingKeyRequest) => Promise<IssueBillingKeyResult>;
  chargeBilling: (request: ChargeBillingRequest) => Promise<ChargeBillingResult>;
  deleteBillingKey: (billingKey: string) => Promise<DeleteBillingKeyResult>;
  findPaymentByOrderId: (orderId: string) => Promise<FindPaymentResult>;
}

const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;
const MAX_AUTH_KEY_LENGTH = 300;
const MAX_BILLING_KEY_LENGTH = 200;
const MAX_ORDER_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 100;
const MAX_FIELD_LENGTH = 200;
const MAX_RECEIPT_URL_LENGTH = 2048;
/** 토스 멱등키 최대 길이 */
const MAX_IDEMPOTENCY_KEY_LENGTH = 300;
const ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,100}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
const TRAILING_SLASH_PATTERN = /\/+$/;

/** 카드 거절류 토스 코드 → CARD_REJECTED */
const CARD_REJECTED_CODES = new Set([
  'REJECT_CARD_COMPANY',
  'REJECT_CARD_PAYMENT',
  'REJECT_ACCOUNT_PAYMENT',
  'INVALID_REJECT_CARD',
  'INVALID_CARD_NUMBER',
  'INVALID_CARD_EXPIRATION',
  'INVALID_STOPPED_CARD',
  'INVALID_CARD_LOST_OR_STOLEN',
  'INVALID_CARD_INSTALLMENT_PLAN',
  'NOT_SUPPORTED_CARD_TYPE',
  'EXCEED_MAX_DAILY_PAYMENT_COUNT',
  'EXCEED_MAX_PAYMENT_AMOUNT',
  'EXCEED_MAX_AMOUNT',
  'EXCEED_MAX_CARD_INSTALLMENT_PLAN',
  'NOT_AVAILABLE_PAYMENT',
  'RESTRICTED_TRANSFER_ACCOUNT',
]);
const USER_CANCEL_CODES = new Set(['PAY_PROCESS_CANCELED', 'USER_CANCEL']);
const CUSTOMER_KEY_MISMATCH_CODE = 'NOT_MATCHES_CUSTOMER_KEY';

/** 토스 오류 코드를 클라이언트에 내려보낼 BillingErrorCode로 */
export const mapTossErrorCode = (code: string): BillingErrorCode => {
  if (CARD_REJECTED_CODES.has(code)) {
    return BillingErrorCode.CARD_REJECTED;
  }

  if (code === CUSTOMER_KEY_MISMATCH_CODE) {
    return BillingErrorCode.CUSTOMER_KEY_MISMATCH;
  }

  if (USER_CANCEL_CODES.has(code)) {
    return BillingErrorCode.USER_CANCELED;
  }

  return BillingErrorCode.PAYMENT_FAILED;
};

/**
 * 결제 결과를 알 수 없는 실패인지: 응답을 못 받음(NETWORK), 2xx인데 본문을 못 읽음(INVALID_RESPONSE), 토스 5xx.
 * 청구(chargeBilling)가 이렇게 끝나면 실제로는 승인됐을 수 있으므로 호출자는 payments 행을 PENDING으로 남기고
 * 다음 실행에서 findPaymentByOrderId로 결과를 확인한 뒤에만 다시 청구해야 한다.
 */
export const isOutcomeUnknown = (result: { ok: true } | TossFailure): boolean =>
  !result.ok &&
  (result.code === TOSS_NETWORK_CODE ||
    result.code === TOSS_INVALID_RESPONSE_CODE ||
    result.code === TOSS_IDEMPOTENT_PROCESSING_CODE ||
    (result.httpStatus !== null && result.httpStatus >= HTTP_SERVER_ERROR));

const readShortText = (value: unknown, maxLength: number = MAX_FIELD_LENGTH): string | null =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= maxLength &&
  !CONTROL_CHARACTER_PATTERN.test(value)
    ? value
    : null;

const isNonEmptyText = (value: string, maxLength: number): boolean =>
  readShortText(value, maxLength) !== null;

const failure = (code: string, httpStatus: number | null): TossFailure => ({ ok: false, code, httpStatus });

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** 오류 본문에서 code만 꺼낸다 (message는 개인정보·내부 정보가 섞일 수 있어 버린다) */
const readErrorCode = (body: unknown): string => {
  if (isRecord(body) && typeof body.code === 'string' && ERROR_CODE_PATTERN.test(body.code)) {
    return body.code;
  }

  return TOSS_UNKNOWN_ERROR_CODE;
};

const readCard = (
  body: Record<string, unknown>,
): { cardIssuerCode: string | null; cardNumberMasked: string | null } => {
  const card = isRecord(body.card) ? body.card : {};

  return {
    cardIssuerCode: readShortText(card.issuerCode),
    cardNumberMasked: readShortText(card.number) ?? readShortText(body.cardNumber),
  };
};

const parseBillingKey = (body: unknown): TossBillingKey | null => {
  if (!isRecord(body)) {
    return null;
  }

  const billingKey = readShortText(body.billingKey, MAX_BILLING_KEY_LENGTH);

  return billingKey === null ? null : { billingKey, ...readCard(body) };
};

/** 결제 응답 검증: paymentKey·status·totalAmount는 필수, 나머지는 없거나 잘못되면 null */
const parsePayment = (body: unknown): TossPayment | null => {
  if (!isRecord(body)) {
    return null;
  }

  const paymentKey = readShortText(body.paymentKey);
  const status = readShortText(body.status);
  const totalAmount = body.totalAmount;

  if (
    paymentKey === null ||
    status === null ||
    typeof totalAmount !== 'number' ||
    !Number.isFinite(totalAmount)
  ) {
    return null;
  }

  const receipt = isRecord(body.receipt) ? body.receipt : {};

  return {
    paymentKey,
    status,
    approvedAt: readShortText(body.approvedAt),
    totalAmount,
    receiptUrl: readShortText(receipt.url, MAX_RECEIPT_URL_LENGTH),
    ...readCard(body),
  };
};

const isValidIdempotencyKey = (value: string | undefined): boolean =>
  value === undefined || isNonEmptyText(value, MAX_IDEMPOTENCY_KEY_LENGTH);

const buildIdempotencyHeader = (value: string | undefined): Record<string, string> =>
  value === undefined ? {} : { 'Idempotency-Key': value };

const isValidChargeRequest = (request: ChargeBillingRequest): boolean =>
  isNonEmptyText(request.billingKey, MAX_BILLING_KEY_LENGTH) &&
  isValidCustomerKey(request.customerKey) &&
  Number.isSafeInteger(request.amount) &&
  request.amount > 0 &&
  isValidOrderId(request.orderId) &&
  isNonEmptyText(request.orderName, MAX_ORDER_NAME_LENGTH) &&
  (request.customerEmail === undefined || isNonEmptyText(request.customerEmail, MAX_EMAIL_LENGTH)) &&
  isValidIdempotencyKey(request.idempotencyKey);

/** 요청 결과: 응답을 받았으면 상태와 본문(JSON이 아니면 undefined), 못 받았으면 null */
interface RawResponse {
  status: number;
  ok: boolean;
  body: unknown;
}

/**
 * 토스페이먼츠 코어 API 클라이언트 (Web API만 사용 — Deno Edge Function·vitest 공용).
 * 모든 메서드는 던지지 않고 판별 가능한 결과를 돌려준다. 시크릿 키·빌링키·토스 message는 결과·오류에 넣지 않는다.
 */
export const createTossApiClient = (options: TossApiClientOptions): TossApiClient => {
  const { secretKey, fetchFn } = options;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TOSS_TIMEOUT_MS;
  const baseUrl = (options.baseUrl ?? DEFAULT_TOSS_BASE_URL).replace(TRAILING_SLASH_PATTERN, '');
  const isConfigured = secretKey !== '';

  /** 응답을 받지 못하면(타임아웃·네트워크 오류·본문 읽기 실패) null. 제한 시간은 본문 읽기까지 포함한다 */
  const send = async (
    method: string,
    path: string,
    body: unknown,
    extraHeaders: Record<string, string>,
  ): Promise<RawResponse | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Basic ${btoa(`${secretKey}:`)}`,
          'Content-Type': 'application/json',
          ...extraHeaders,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await response.text();

      return { status: response.status, ok: response.ok, body: text === '' ? undefined : parseJson(text) };
    } catch {
      // 원인(오류 객체)은 요청 정보가 섞일 수 있어 버린다
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  /** 공통 처리: 설정 없음·응답 없음·오류 응답을 실패로, 2xx면 parse 결과(null이면 INVALID_RESPONSE) */
  const request = async <T>(
    method: string,
    path: string,
    body: unknown,
    parse: (raw: RawResponse) => T | null,
    extraHeaders: Record<string, string> = {},
  ): Promise<{ ok: true; value: T } | TossFailure> => {
    if (!isConfigured) {
      return failure(TOSS_NOT_CONFIGURED_CODE, null);
    }

    const raw = await send(method, path, body, extraHeaders);

    if (raw === null) {
      return failure(TOSS_NETWORK_CODE, null);
    }

    if (!raw.ok) {
      return failure(readErrorCode(raw.body), raw.status);
    }

    const value = parse(raw);

    return value === null ? failure(TOSS_INVALID_RESPONSE_CODE, raw.status) : { ok: true, value };
  };

  const issueBillingKey = async (input: IssueBillingKeyRequest): Promise<IssueBillingKeyResult> => {
    if (
      !isNonEmptyText(input.authKey, MAX_AUTH_KEY_LENGTH) ||
      !isValidCustomerKey(input.customerKey) ||
      !isValidIdempotencyKey(input.idempotencyKey)
    ) {
      return failure(TOSS_INVALID_REQUEST_CODE, null);
    }

    const result = await request(
      'POST',
      '/v1/billing/authorizations/issue',
      { authKey: input.authKey, customerKey: input.customerKey },
      (raw) => parseBillingKey(raw.body),
      buildIdempotencyHeader(input.idempotencyKey),
    );

    return result.ok ? { ok: true, billing: result.value } : result;
  };

  const chargeBilling = async (input: ChargeBillingRequest): Promise<ChargeBillingResult> => {
    if (!isValidChargeRequest(input)) {
      return failure(TOSS_INVALID_REQUEST_CODE, null);
    }

    const body = {
      customerKey: input.customerKey,
      amount: input.amount,
      orderId: input.orderId,
      orderName: input.orderName,
      ...(input.customerEmail === undefined ? {} : { customerEmail: input.customerEmail }),
    };
    const result = await request(
      'POST',
      `/v1/billing/${encodeURIComponent(input.billingKey)}`,
      body,
      (raw) => parsePayment(raw.body),
      buildIdempotencyHeader(input.idempotencyKey),
    );

    if (!result.ok) {
      return result;
    }

    if (result.value.status !== TOSS_PAYMENT_DONE) {
      return failure(TOSS_NOT_DONE_CODE, null);
    }

    if (result.value.totalAmount !== input.amount) {
      // 승인은 됐지만 금액이 다르다 — 성공으로 처리하지 않고 결제를 담아 돌려준다 (호출자가 NEEDS_REVIEW로 기록)
      return { ...failure(TOSS_AMOUNT_MISMATCH_CODE, null), approvedPayment: result.value };
    }

    return { ok: true, payment: result.value };
  };

  const deleteBillingKey = async (billingKey: string): Promise<DeleteBillingKeyResult> => {
    if (!isNonEmptyText(billingKey, MAX_BILLING_KEY_LENGTH)) {
      return failure(TOSS_INVALID_REQUEST_CODE, null);
    }

    const result = await request(
      'DELETE',
      `/v1/billing/${encodeURIComponent(billingKey)}`,
      undefined,
      () => true,
    );

    return result.ok ? { ok: true } : result;
  };

  const findPaymentByOrderId = async (orderId: string): Promise<FindPaymentResult> => {
    if (!isValidOrderId(orderId)) {
      return failure(TOSS_INVALID_REQUEST_CODE, null);
    }

    const result = await request(
      'GET',
      `/v1/payments/orders/${encodeURIComponent(orderId)}`,
      undefined,
      (raw) => parsePayment(raw.body),
    );

    if (!result.ok) {
      return result.httpStatus === HTTP_NOT_FOUND ? { ok: true, payment: null } : result;
    }

    return { ok: true, payment: result.value };
  };

  return { issueBillingKey, chargeBilling, deleteBillingKey, findPaymentByOrderId };
};
