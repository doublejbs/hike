import { BillingErrorCode } from './BillingErrorCode.ts';
import { isValidOrderId } from './BillingOrderId.ts';
import { isValidCustomerKey } from './CustomerKeyRule.ts';
import { PortOnePaymentStatus } from './PortOnePaymentStatus.ts';
import { ProviderPaymentStatus } from './ProviderPaymentStatus.ts';
import { ReviewReason } from './ReviewReason.ts';
import { isRecord } from './TypeGuard.ts';

export const DEFAULT_PORTONE_BASE_URL = 'https://api.portone.io';
/**
 * 청구 호출 제한 시간. 카드 자동결제 승인은 결제사 응답에 따라 오래 걸릴 수 있어 60초를 둔다.
 * 조회(빌링키·결제)는 읽기 전용이라 짧게 둔다 — billing-confirm이 조회 + 청구 + 결제 조회를 부르므로
 * 합이 Edge Function 실행 한도(150초) 안에 들어야 한다.
 */
export const DEFAULT_PORTONE_TIMEOUT_MS = 60000;
export const DEFAULT_PORTONE_LOOKUP_TIMEOUT_MS = 15000;
/** 결제 통화 (원화만 받는다) */
const PORTONE_CURRENCY = 'KRW';
/** 빌링키 삭제 사유 (네이버페이 등 일부 결제사는 사유가 필요하다) */
const BILLING_KEY_DELETE_REASON = '구독 결제 수단 정리';

/** 응답을 받지 못함(타임아웃·네트워크 오류) — 결제 결과 불명 */
export const PAYMENT_NETWORK_CODE = 'NETWORK';
/** 2xx 응답인데 본문을 해석·검증할 수 없음 — 결제 결과 불명 */
export const PAYMENT_INVALID_RESPONSE_CODE = 'INVALID_RESPONSE';
/** 청구 뒤 결제 상세를 읽지 못함(조회 실패·결제 없음) — 결제 결과 불명 */
export const PAYMENT_LOOKUP_FAILED_CODE = 'PAYMENT_LOOKUP_FAILED';
/** 청구 뒤 결제가 아직 끝나지 않은 상태(준비·대기) — 결제 결과 불명 */
export const PAYMENT_NOT_SETTLED_CODE = 'PAYMENT_NOT_SETTLED';
/** API Secret·Store ID가 설정되지 않음 (호출하지 않음) */
export const PAYMENT_NOT_CONFIGURED_CODE = 'NOT_CONFIGURED';
/** 승인 금액이 요청 금액과 다름 (또는 승인 뒤 일부 취소됨) */
export const PAYMENT_AMOUNT_MISMATCH_CODE = ReviewReason.AMOUNT_MISMATCH;
/** 승인됐지만 테스트 채널 결제 (테스트 채널 허용이 꺼져 있을 때) */
export const PAYMENT_TEST_CHANNEL_CODE = ReviewReason.TEST_CHANNEL;
/** 승인됐지만 결제의 빌링키가 청구한 빌링키와 다름 */
export const PAYMENT_BILLING_KEY_MISMATCH_CODE = ReviewReason.PAYMENT_BILLING_KEY_MISMATCH;
/** 청구 4xx인데 오류 type을 알아볼 수 없거나 408(요청 시간 초과) — 결제 결과 불명 */
export const PAYMENT_UNRECOGNIZED_ERROR_CODE = 'UNRECOGNIZED_ERROR';
/** 빌링키가 없거나 이미 삭제됨 — 결제 수단 없음 (갱신에서 빌링키가 사라졌을 때와 같은 분류) */
export const BILLING_KEY_MISSING_CODE = 'BILLING_KEY_MISSING';
/** 빌링키가 이 상점·이 고객 것이 아니거나 발급 상태가 아님 (없는 빌링키도 구분하지 않는다) */
export const BILLING_KEY_MISMATCH_CODE = 'BILLING_KEY_MISMATCH';
/** 결제사 오류(PG_PROVIDER) 뒤 조회해 보니 결제 실패로 확정됨 — 카드 거절류 */
export const PG_REJECTED_CODE = 'PG_REJECTED';
/** 청구 뒤 결제가 실패·취소 상태로 확인됨 */
export const PAYMENT_NOT_PAID_CODE = 'PAYMENT_NOT_PAID';
/** 오류 응답에 형식에 맞는 type이 없음 */
const UNKNOWN_ERROR_CODE = 'UNKNOWN_ERROR';
/** 입력이 잘못됨 (호출하지 않음) */
const INVALID_INPUT_CODE = 'INVALID_INPUT';

/** 포트원 오류 type (OpenAPI 스키마의 오류 판별자 중 분기에 쓰는 것) */
const ALREADY_PAID_TYPE = 'ALREADY_PAID';
const PG_PROVIDER_TYPE = 'PG_PROVIDER';
const BILLING_KEY_NOT_FOUND_TYPE = 'BILLING_KEY_NOT_FOUND';
const BILLING_KEY_ALREADY_DELETED_TYPE = 'BILLING_KEY_ALREADY_DELETED';
const PAYMENT_NOT_FOUND_TYPE = 'PAYMENT_NOT_FOUND';
const UNAUTHORIZED_TYPE = 'UNAUTHORIZED';
const FORBIDDEN_TYPE = 'FORBIDDEN';
const CHANNEL_NOT_FOUND_TYPE = 'CHANNEL_NOT_FOUND';
/** 실 연동 채널 (OpenAPI 스키마 SelectedChannelType: LIVE | TEST) */
const LIVE_CHANNEL_TYPE = 'LIVE';
/** 빌링키 조회 응답의 발급 완료 상태 */
const BILLING_KEY_ISSUED_STATUS = 'ISSUED';
/** 빌링키 결제수단 중 카드 항목의 type */
const BILLING_KEY_CARD_METHOD_TYPE = 'BillingKeyPaymentMethodCard';
/** 결제수단 중 카드 항목의 type */
const PAYMENT_CARD_METHOD_TYPE = 'PaymentMethodCard';

/** 주입하는 fetch (전역 fetch와 같은 모양) */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface PortOneApiClientOptions {
  /** PORTONE_API_SECRET (V2 API Secret). 결과·오류·로그에 넣지 않는다 */
  apiSecret: string;
  /** PORTONE_STORE_ID (store-<uuid>) */
  storeId: string;
  fetchFn: FetchFn;
  /** 청구 호출 제한 시간 */
  timeoutMs?: number;
  /** 조회·삭제 호출 제한 시간 */
  lookupTimeoutMs?: number;
  baseUrl?: string;
  /**
   * 테스트 채널(SelectedChannelType TEST) 빌링키·결제를 받을지 (PORTONE_ALLOW_TEST_CHANNEL=true, 기본 false).
   * 꺼져 있으면 테스트 채널 빌링키는 BILLING_KEY_MISMATCH, 테스트 채널 승인은 운영자 확인(TEST_CHANNEL)으로 본다.
   */
  allowTestChannel?: boolean;
}

/** 실패 결과. code는 포트원 오류 type 또는 위 *_CODE. httpStatus는 응답을 받지 못했거나 호출 전에 거부하면 null */
export interface PaymentFailure {
  ok: false;
  code: string;
  httpStatus: number | null;
}

export interface VerifiedBillingKey {
  /** 빌링키. private.billing_customers에만 저장하고 결과 외의 곳(로그·응답)에 넣지 않는다 */
  billingKey: string;
  /** 포트원 card.issuer (발급사 값 원문) */
  cardIssuerCode: string | null;
  cardNumberMasked: string | null;
}

/** 결제 조회 응답에서 꺼내는 필드 */
export interface ProviderPayment {
  /** 포트원 transactionId (payments.payment_key) */
  paymentKey: string;
  status: ProviderPaymentStatus;
  /** 포트원 paidAt */
  approvedAt: string | null;
  /** 포트원 amount.total */
  totalAmount: number;
  receiptUrl: string | null;
  cardIssuerCode: string | null;
  cardNumberMasked: string | null;
  /** 결제 채널이 실 연동(LIVE)이거나 테스트 채널이 허용됨. 채널 type이 없거나 모르는 값이면 LIVE가 아닌 것으로 본다 */
  isChannelAllowed: boolean;
}

export type VerifyBillingKeyResult = { ok: true; billing: VerifiedBillingKey } | PaymentFailure;

/**
 * 승인은 됐지만 성공으로 볼 수 없음(금액 다름·일부 취소·테스트 채널·다른 빌링키) — 호출자가 paymentKey를 기록하고
 * 운영자 확인(NEEDS_REVIEW)으로 넘길 수 있게 결제와 사유를 담는다. code는 reviewReason과 같다
 */
export interface NeedsReviewFailure extends PaymentFailure {
  approvedPayment: ProviderPayment;
  reviewReason: ReviewReason;
}

export type ChargeBillingResult = { ok: true; payment: ProviderPayment } | PaymentFailure | NeedsReviewFailure;

/** 운영자 확인이 필요한 승인인지 (승인된 결제가 함께 온 실패) */
export const isNeedsReview = (result: ChargeBillingResult): result is NeedsReviewFailure =>
  !result.ok && 'approvedPayment' in result;

export type DeleteBillingKeyResult = { ok: true } | PaymentFailure;
/** payment가 null이면 그 주문번호의 결제가 없다(404 PAYMENT_NOT_FOUND) */
export type FindPaymentResult = { ok: true; payment: ProviderPayment | null } | PaymentFailure;

export interface VerifyBillingKeyRequest {
  /** 결제창에서 돌아온 빌링키 */
  billingKey: string;
  /** 이 계정의 customerKey — 빌링키의 customer.id와 같아야 한다 */
  customerKey: string;
}

/** 빌링키 결제 요청의 customer 중 발급 정보에서 옮기는 부분 */
interface IssuedCustomer {
  name?: { full: string };
  phoneNumber?: string;
  email?: string;
}

export interface ChargeBillingRequest {
  billingKey: string;
  customerKey: string;
  /** 원 단위 양의 정수 (서버 BillingPricing 값) */
  amount: number;
  /** 주문번호 = 포트원 paymentId. 같은 paymentId는 한 번만 결제된다(다시 보내면 ALREADY_PAID) */
  orderId: string;
  orderName: string;
  customerEmail?: string;
}

/** 결제 대행사 API 포트 (결제 핸들러는 이 모양에만 기댄다) */
export interface PaymentProviderClient {
  verifyBillingKey: (request: VerifyBillingKeyRequest) => Promise<VerifyBillingKeyResult>;
  chargeBilling: (request: ChargeBillingRequest) => Promise<ChargeBillingResult>;
  deleteBillingKey: (billingKey: string) => Promise<DeleteBillingKeyResult>;
  findPaymentByOrderId: (orderId: string) => Promise<FindPaymentResult>;
}

const HTTP_SERVER_ERROR = 500;
/** 요청 시간 초과 — 포트원이 요청을 처리했는지 알 수 없다 */
const HTTP_REQUEST_TIMEOUT = 408;
/** 결제사 오류 결과를 끝내 확인하지 못했을 때 남기는 상태 (5xx라 결과 불명으로 분류된다) */
const HTTP_BAD_GATEWAY = 502;
const MAX_BILLING_KEY_LENGTH = 200;
const MAX_ORDER_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 100;
const MAX_CUSTOMER_NAME_LENGTH = 100;
const MAX_PHONE_LENGTH = 20;
const MAX_FIELD_LENGTH = 200;
const MAX_RECEIPT_URL_LENGTH = 2048;
const ERROR_TYPE_PATTERN = /^[A-Z0-9_]{1,100}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
const TRAILING_SLASH_PATTERN = /\/+$/;

/** 결과 불명으로 보는 실패 코드 (그 밖에는 5xx 응답) */
const OUTCOME_UNKNOWN_CODES = new Set<string>([
  PAYMENT_NETWORK_CODE,
  PAYMENT_UNRECOGNIZED_ERROR_CODE,
  PAYMENT_INVALID_RESPONSE_CODE,
  PAYMENT_LOOKUP_FAILED_CODE,
  PAYMENT_NOT_SETTLED_CODE,
]);

const PAYMENT_STATUS_MAP: Record<PortOnePaymentStatus, ProviderPaymentStatus> = {
  [PortOnePaymentStatus.READY]: ProviderPaymentStatus.IN_PROGRESS,
  [PortOnePaymentStatus.PAY_PENDING]: ProviderPaymentStatus.IN_PROGRESS,
  [PortOnePaymentStatus.PENDING]: ProviderPaymentStatus.IN_PROGRESS,
  [PortOnePaymentStatus.VIRTUAL_ACCOUNT_ISSUED]: ProviderPaymentStatus.IN_PROGRESS,
  [PortOnePaymentStatus.PAID]: ProviderPaymentStatus.PAID,
  [PortOnePaymentStatus.FAILED]: ProviderPaymentStatus.FAILED,
  [PortOnePaymentStatus.PARTIAL_CANCELLED]: ProviderPaymentStatus.PARTIAL_CANCELLED,
  [PortOnePaymentStatus.CANCELLED]: ProviderPaymentStatus.CANCELLED,
};
const KNOWN_PAYMENT_STATUSES = new Set<string>(Object.values(PortOnePaymentStatus));

/** 운영자 설정 오류로 보는 실패 코드 (API Secret·권한·채널) — 고객 결제 실패로 세지 않는다 */
const PROVIDER_CONFIG_ERROR_CODES = new Set([
  PAYMENT_NOT_CONFIGURED_CODE,
  UNAUTHORIZED_TYPE,
  FORBIDDEN_TYPE,
  CHANNEL_NOT_FOUND_TYPE,
]);

/** 실패 코드 → 클라이언트에 내려보낼 BillingErrorCode */
const ERROR_CODE_MAP: Record<string, BillingErrorCode> = {
  [PG_REJECTED_CODE]: BillingErrorCode.CARD_REJECTED,
  [BILLING_KEY_MISMATCH_CODE]: BillingErrorCode.CUSTOMER_KEY_MISMATCH,
};

/** 결제 실패 코드를 클라이언트에 내려보낼 BillingErrorCode로 (모르는 코드는 PAYMENT_FAILED) */
export const mapPaymentErrorCode = (code: string): BillingErrorCode => ERROR_CODE_MAP[code] ?? BillingErrorCode.PAYMENT_FAILED;

/**
 * 운영자 설정 오류인지: API Secret·Store ID 없음(NOT_CONFIGURED), 포트원 UNAUTHORIZED·FORBIDDEN·CHANNEL_NOT_FOUND.
 * 고객 카드 문제가 아니므로 갱신 실패(재시도 횟수·PAST_DUE·빌링키 삭제)로 세지 않고, 클라이언트에는 NOT_CONFIGURED로 알린다.
 */
export const isProviderConfigError = (result: { ok: true } | PaymentFailure): boolean =>
  !result.ok && PROVIDER_CONFIG_ERROR_CODES.has(result.code);

/**
 * 결제 결과를 알 수 없는 실패인지: 응답을 못 받음(NETWORK), 2xx인데 본문을 못 읽음(INVALID_RESPONSE),
 * 청구 4xx인데 오류 type을 알아볼 수 없음·408(UNRECOGNIZED_ERROR),
 * 청구 뒤 상세를 못 읽음(PAYMENT_LOOKUP_FAILED)·아직 끝나지 않음(PAYMENT_NOT_SETTLED), 포트원 5xx.
 * 청구(chargeBilling)가 이렇게 끝나면 실제로는 승인됐을 수 있으므로 호출자는 payments 행을 PENDING으로 남기고
 * 다음 실행에서 findPaymentByOrderId로 결과를 확인한 뒤에만 다시 청구해야 한다.
 */
export const isOutcomeUnknown = (result: { ok: true } | PaymentFailure): boolean =>
  !result.ok &&
  (OUTCOME_UNKNOWN_CODES.has(result.code) || (result.httpStatus !== null && result.httpStatus >= HTTP_SERVER_ERROR));

const readShortText = (value: unknown, maxLength: number = MAX_FIELD_LENGTH): string | null =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= maxLength &&
  !CONTROL_CHARACTER_PATTERN.test(value)
    ? value
    : null;

const isNonEmptyText = (value: string, maxLength: number): boolean =>
  readShortText(value, maxLength) !== null;

const failure = (code: string, httpStatus: number | null): PaymentFailure => ({ ok: false, code, httpStatus });

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** 오류 본문에서 type만 꺼낸다 (message·pgMessage는 개인정보·내부 정보가 섞일 수 있어 버린다) */
const readErrorType = (body: unknown): string => {
  if (isRecord(body) && typeof body.type === 'string' && ERROR_TYPE_PATTERN.test(body.type)) {
    return body.type;
  }

  return UNKNOWN_ERROR_CODE;
};

interface CardFields {
  cardIssuerCode: string | null;
  cardNumberMasked: string | null;
}

const EMPTY_CARD: CardFields = { cardIssuerCode: null, cardNumberMasked: null };

const readCardDetail = (card: unknown): CardFields =>
  isRecord(card) ? { cardIssuerCode: readShortText(card.issuer), cardNumberMasked: readShortText(card.number) } : EMPTY_CARD;

/** 빌링키 결제수단 목록에서 카드 항목의 카드 정보 (없으면 null 두 개) */
const readBillingKeyCard = (methods: unknown): CardFields => {
  if (!Array.isArray(methods)) {
    return EMPTY_CARD;
  }

  const cardMethod = methods.find(
    (method: unknown) => isRecord(method) && method.type === BILLING_KEY_CARD_METHOD_TYPE,
  ) as Record<string, unknown> | undefined;

  return cardMethod === undefined ? EMPTY_CARD : readCardDetail(cardMethod.card);
};

const readPaymentCard = (method: unknown): CardFields =>
  isRecord(method) && method.type === PAYMENT_CARD_METHOD_TYPE ? readCardDetail(method.card) : EMPTY_CARD;

/** 채널 정보가 실 연동(LIVE)인지. 없거나 모르는 type이면 false */
const isLiveChannel = (channel: unknown): boolean => isRecord(channel) && channel.type === LIVE_CHANNEL_TYPE;

/** 결제 조회 응답에서 읽은 결제와 (청구 대조용) 빌링키 원문. 빌링키는 결과 밖으로 내보내지 않는다 */
interface ParsedPayment {
  payment: ProviderPayment;
  /** 응답의 billingKey (없으면 undefined·null) */
  billingKey: unknown;
}

/** 결제 조회 응답 검증: status(아는 값)·transactionId·amount.total은 필수, 나머지는 없거나 잘못되면 null */
const parsePayment = (body: unknown, allowTestChannel: boolean): ParsedPayment | null => {
  if (!isRecord(body) || typeof body.status !== 'string' || !KNOWN_PAYMENT_STATUSES.has(body.status)) {
    return null;
  }

  const paymentKey = readShortText(body.transactionId);
  const amount = isRecord(body.amount) ? body.amount : {};
  const totalAmount = amount.total;

  if (paymentKey === null || typeof totalAmount !== 'number' || !Number.isFinite(totalAmount)) {
    return null;
  }

  return {
    payment: {
      paymentKey,
      status: PAYMENT_STATUS_MAP[body.status as PortOnePaymentStatus],
      approvedAt: readShortText(body.paidAt),
      totalAmount,
      receiptUrl: readShortText(body.receiptUrl, MAX_RECEIPT_URL_LENGTH),
      ...readPaymentCard(body.method),
      isChannelAllowed: allowTestChannel || isLiveChannel(body.channel),
    },
    billingKey: body.billingKey,
  };
};

/** 빌링키의 채널 목록이 모두 실 연동(LIVE)인지. 목록이 없거나 비었거나 모르는 type이 있으면 false */
const isAllLiveChannels = (channels: unknown): boolean =>
  Array.isArray(channels) && channels.length > 0 && channels.every(isLiveChannel);

const needsReview = (payment: ProviderPayment, reason: ReviewReason): NeedsReviewFailure => ({
  ...failure(reason, null),
  approvedPayment: payment,
  reviewReason: reason,
});

const isValidChargeRequest = (request: ChargeBillingRequest): boolean =>
  isNonEmptyText(request.billingKey, MAX_BILLING_KEY_LENGTH) &&
  isValidCustomerKey(request.customerKey) &&
  Number.isSafeInteger(request.amount) &&
  request.amount > 0 &&
  isValidOrderId(request.orderId) &&
  isNonEmptyText(request.orderName, MAX_ORDER_NAME_LENGTH) &&
  (request.customerEmail === undefined || isNonEmptyText(request.customerEmail, MAX_EMAIL_LENGTH));

/** 받은 응답: 상태와 본문(JSON이 아니면 undefined) */
interface RawResponse {
  status: number;
  ok: boolean;
  body: unknown;
}

/** 호출 결과: 2xx면 본문, 아니면 실패 (오류 type·상태) */
type CallResult = { ok: true; body: unknown; status: number } | PaymentFailure;

/**
 * 포트원 V2 REST API 클라이언트 (Web API만 사용 — Deno Edge Function·vitest 공용).
 * 모든 메서드는 던지지 않고 판별 가능한 결과를 돌려준다. API Secret·빌링키·포트원 message는 결과·오류에 넣지 않는다.
 */
export const createPortOneApiClient = (options: PortOneApiClientOptions): PaymentProviderClient => {
  const { apiSecret, storeId, fetchFn } = options;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PORTONE_TIMEOUT_MS;
  const lookupTimeoutMs = options.lookupTimeoutMs ?? DEFAULT_PORTONE_LOOKUP_TIMEOUT_MS;
  const baseUrl = (options.baseUrl ?? DEFAULT_PORTONE_BASE_URL).replace(TRAILING_SLASH_PATTERN, '');
  const isConfigured = apiSecret !== '' && storeId !== '';
  const allowTestChannel = options.allowTestChannel === true;

  const buildUrl = (path: string, query: Record<string, string> = {}): string => {
    const params = new URLSearchParams({ storeId, ...query });

    return `${baseUrl}${path}?${params.toString()}`;
  };

  /** 응답을 받지 못하면(타임아웃·네트워크 오류·본문 읽기 실패) null. 제한 시간은 본문 읽기까지 포함한다 */
  const send = async (method: string, url: string, body: unknown, limitMs: number): Promise<RawResponse | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);

    try {
      const response = await fetchFn(url, {
        method,
        headers: {
          Authorization: `PortOne ${apiSecret}`,
          'Content-Type': 'application/json',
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

  /** 공통 처리: 설정 없음·응답 없음·오류 응답(type)을 실패로, 2xx면 본문 */
  const call = async (method: string, url: string, body: unknown, limitMs: number): Promise<CallResult> => {
    if (!isConfigured) {
      return failure(PAYMENT_NOT_CONFIGURED_CODE, null);
    }

    const raw = await send(method, url, body, limitMs);

    if (raw === null) {
      return failure(PAYMENT_NETWORK_CODE, null);
    }

    if (!raw.ok) {
      return failure(readErrorType(raw.body), raw.status);
    }

    return { ok: true, body: raw.body, status: raw.status };
  };

  const verifyBillingKey = async (input: VerifyBillingKeyRequest): Promise<VerifyBillingKeyResult> => {
    if (!isNonEmptyText(input.billingKey, MAX_BILLING_KEY_LENGTH) || !isValidCustomerKey(input.customerKey)) {
      return failure(INVALID_INPUT_CODE, null);
    }

    const result = await call(
      'GET',
      buildUrl(`/billing-keys/${encodeURIComponent(input.billingKey)}`),
      undefined,
      lookupTimeoutMs,
    );

    if (!result.ok) {
      // 없는 빌링키와 남의 빌링키를 구분해 알려 주지 않는다
      return result.code === BILLING_KEY_NOT_FOUND_TYPE ? failure(BILLING_KEY_MISMATCH_CODE, result.httpStatus) : result;
    }

    const { body } = result;

    if (!isRecord(body) || typeof body.status !== 'string') {
      return failure(PAYMENT_INVALID_RESPONSE_CODE, result.status);
    }

    const customer = isRecord(body.customer) ? body.customer : {};

    // 테스트 채널 빌링키는 실결제가 되지 않는다 — 허용하지 않으면 남의 빌링키와 같은 불일치로 거부한다
    if (
      body.status !== BILLING_KEY_ISSUED_STATUS ||
      body.storeId !== storeId ||
      customer.id !== input.customerKey ||
      body.billingKey !== input.billingKey ||
      (!allowTestChannel && !isAllLiveChannels(body.channels))
    ) {
      return failure(BILLING_KEY_MISMATCH_CODE, null);
    }

    return { ok: true, billing: { billingKey: input.billingKey, ...readBillingKeyCard(body.methods) } };
  };

  /** 결제 조회 (빌링키 원문 포함 — 내부 대조용). parsed가 null이면 결제 없음(404 PAYMENT_NOT_FOUND) */
  const lookupPayment = async (
    orderId: string,
  ): Promise<{ ok: true; parsed: ParsedPayment | null } | PaymentFailure> => {
    if (!isValidOrderId(orderId)) {
      return failure(INVALID_INPUT_CODE, null);
    }

    const result = await call('GET', buildUrl(`/payments/${encodeURIComponent(orderId)}`), undefined, lookupTimeoutMs);

    if (!result.ok) {
      return result.code === PAYMENT_NOT_FOUND_TYPE ? { ok: true, parsed: null } : result;
    }

    const parsed = parsePayment(result.body, allowTestChannel);

    return parsed === null ? failure(PAYMENT_INVALID_RESPONSE_CODE, result.status) : { ok: true, parsed };
  };

  const findPaymentByOrderId = async (orderId: string): Promise<FindPaymentResult> => {
    const found = await lookupPayment(orderId);

    if (!found.ok) {
      return found;
    }

    return { ok: true, payment: found.parsed === null ? null : found.parsed.payment };
  };

  /**
   * 승인(또는 일부 취소)된 결제를 이번 청구의 실결제로 믿을 수 있는지: 허용되지 않은 채널이면 TEST_CHANNEL,
   * 응답의 빌링키가 있는데 청구한 빌링키와 다르면 PAYMENT_BILLING_KEY_MISMATCH(미리 결제된 paymentId 등), 아니면 null
   */
  const findTrustIssue = (parsed: ParsedPayment, billingKey: string): ReviewReason | null => {
    if (!parsed.payment.isChannelAllowed) {
      return ReviewReason.TEST_CHANNEL;
    }

    if (parsed.billingKey !== undefined && parsed.billingKey !== null && parsed.billingKey !== billingKey) {
      return ReviewReason.PAYMENT_BILLING_KEY_MISMATCH;
    }

    return null;
  };

  /** 승인된 결제 확인: 채널·빌링키가 믿을 수 없으면 운영자 확인, 금액이 같으면 성공, 다르면 금액 불일치 운영자 확인 */
  const toApprovedResult = (parsed: ParsedPayment, input: ChargeBillingRequest): ChargeBillingResult => {
    const { payment } = parsed;
    const trustIssue = findTrustIssue(parsed, input.billingKey);

    if (trustIssue !== null) {
      return needsReview(payment, trustIssue);
    }

    return payment.totalAmount === input.amount ? { ok: true, payment } : needsReview(payment, ReviewReason.AMOUNT_MISMATCH);
  };

  /** 청구가 받아들여졌거나(200) 이미 결제된(ALREADY_PAID) 주문의 상세를 읽어 결과를 정한다 */
  const settleAcceptedCharge = async (input: ChargeBillingRequest): Promise<ChargeBillingResult> => {
    const found = await lookupPayment(input.orderId);

    if (!found.ok || found.parsed === null) {
      return failure(PAYMENT_LOOKUP_FAILED_CODE, null);
    }

    const { parsed } = found;

    switch (parsed.payment.status) {
      case ProviderPaymentStatus.PAID:
        return toApprovedResult(parsed, input);
      case ProviderPaymentStatus.PARTIAL_CANCELLED:
        // 승인됐던 결제가 일부 취소됐다 — 성공으로 보지 않고 운영자 확인으로 넘긴다
        return needsReview(parsed.payment, findTrustIssue(parsed, input.billingKey) ?? ReviewReason.AMOUNT_MISMATCH);
      case ProviderPaymentStatus.FAILED:
      case ProviderPaymentStatus.CANCELLED:
        return failure(PAYMENT_NOT_PAID_CODE, null);
      case ProviderPaymentStatus.IN_PROGRESS:
      default:
        return failure(PAYMENT_NOT_SETTLED_CODE, null);
    }
  };

  /** 결제사 오류(PG_PROVIDER) 뒤 조회: 실패면 카드 거절 확정, 승인이면 성공, 그 밖·조회 실패면 결과 불명(원래 실패 그대로) */
  const settlePgProviderError = async (input: ChargeBillingRequest): Promise<ChargeBillingResult> => {
    const unknown = failure(PG_PROVIDER_TYPE, HTTP_BAD_GATEWAY);
    const found = await lookupPayment(input.orderId);

    if (!found.ok || found.parsed === null) {
      return unknown;
    }

    const { parsed } = found;

    if (parsed.payment.status === ProviderPaymentStatus.FAILED) {
      return failure(PG_REJECTED_CODE, null);
    }

    if (parsed.payment.status === ProviderPaymentStatus.PAID) {
      return toApprovedResult(parsed, input);
    }

    return unknown;
  };

  /**
   * 빌링키 발급 때 결제창에 입력된 구매자 정보(이름·휴대폰·이메일)를 읽는다. 일부 결제사(KG이니시스)는 빌링키 결제에
   * 이 값들이 필수인데, 우리는 휴대폰 번호를 저장하지 않으므로 청구 때마다 포트원에서 읽어 그대로 넘긴다.
   * 조회에 실패하면 빈 값으로 청구를 이어 간다(돈이 움직이기 전이고, 필수 값이 없으면 결제사가 거절한다).
   */
  const readIssuedCustomer = async (billingKey: string): Promise<IssuedCustomer> => {
    const result = await call(
      'GET',
      buildUrl(`/billing-keys/${encodeURIComponent(billingKey)}`),
      undefined,
      lookupTimeoutMs,
    );

    if (!result.ok || !isRecord(result.body) || !isRecord(result.body.customer)) {
      return {};
    }

    const { customer } = result.body;
    const name = readShortText(customer.name, MAX_CUSTOMER_NAME_LENGTH);
    const phoneNumber = readShortText(customer.phoneNumber, MAX_PHONE_LENGTH);
    const email = readShortText(customer.email, MAX_EMAIL_LENGTH);

    return {
      ...(name === null ? {} : { name: { full: name } }),
      ...(phoneNumber === null ? {} : { phoneNumber }),
      ...(email === null ? {} : { email }),
    };
  };

  const chargeBilling = async (input: ChargeBillingRequest): Promise<ChargeBillingResult> => {
    if (!isValidChargeRequest(input)) {
      return failure(INVALID_INPUT_CODE, null);
    }

    const issued = await readIssuedCustomer(input.billingKey);
    const customer = {
      ...issued,
      id: input.customerKey,
      ...(input.customerEmail === undefined ? {} : { email: input.customerEmail }),
    };
    const result = await call(
      'POST',
      `${baseUrl}/payments/${encodeURIComponent(input.orderId)}/billing-key`,
      {
        storeId,
        billingKey: input.billingKey,
        orderName: input.orderName,
        amount: { total: input.amount },
        currency: PORTONE_CURRENCY,
        customer,
      },
      timeoutMs,
    );

    if (result.ok) {
      // 성공 응답은 요약뿐이다 — 모양이 맞을 때만 상세를 읽는다(아니면 결과 불명)
      return isRecord(result.body) && isRecord(result.body.payment)
        ? settleAcceptedCharge(input)
        : failure(PAYMENT_INVALID_RESPONSE_CODE, result.status);
    }

    if (result.code === ALREADY_PAID_TYPE) {
      // 이전 시도가 이미 결제됐다
      return settleAcceptedCharge(input);
    }

    if (result.code === PG_PROVIDER_TYPE) {
      return settlePgProviderError(input);
    }

    if (result.code === BILLING_KEY_NOT_FOUND_TYPE || result.code === BILLING_KEY_ALREADY_DELETED_TYPE) {
      return failure(BILLING_KEY_MISSING_CODE, result.httpStatus);
    }

    // 알아볼 수 없는 4xx(본문에 형식에 맞는 type이 없음)·408은 포트원이 처리했는지 알 수 없다 — 확정 실패가 아니라 결과 불명
    if (result.code === UNKNOWN_ERROR_CODE || result.httpStatus === HTTP_REQUEST_TIMEOUT) {
      return failure(PAYMENT_UNRECOGNIZED_ERROR_CODE, result.httpStatus);
    }

    return result;
  };

  const deleteBillingKey = async (billingKey: string): Promise<DeleteBillingKeyResult> => {
    if (!isNonEmptyText(billingKey, MAX_BILLING_KEY_LENGTH)) {
      return failure(INVALID_INPUT_CODE, null);
    }

    const result = await call(
      'DELETE',
      buildUrl(`/billing-keys/${encodeURIComponent(billingKey)}`, { reason: BILLING_KEY_DELETE_REASON }),
      undefined,
      lookupTimeoutMs,
    );

    // 이미 삭제된 빌링키는 목적을 이룬 것으로 본다
    if (result.ok || result.code === BILLING_KEY_ALREADY_DELETED_TYPE) {
      return { ok: true };
    }

    return result;
  };

  return { verifyBillingKey, chargeBilling, deleteBillingKey, findPaymentByOrderId };
};
