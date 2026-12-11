import { BillingCallbackKind } from './BillingCallbackKind';
import { BillingErrorCode } from './BillingErrorCode';
import { isValidCustomerKey } from './CustomerKeyRule';
import type { PlanInterval } from './PlanInterval';
import { isPlanInterval } from './PlanIntervalGuard';

/** 실패 주소에 형식에 맞는 code가 없을 때 쓰는 코드 */
export const BILLING_CALLBACK_UNKNOWN_CODE = 'UNKNOWN_CALLBACK_ERROR';

export type BillingCallbackResult =
  | { kind: BillingCallbackKind.NONE }
  | { kind: BillingCallbackKind.SUCCESS; billingKey: string; customerKey: string; interval: PlanInterval }
  /**
   * code: 포트원 오류 코드 또는 우리 코드(INVALID_CALLBACK, BILLING_CALLBACK_UNKNOWN_CODE).
   * message: 포트원이 붙인 설명 원문(정리·200자 제한). 누구나 주소에 넣을 수 있는 값이므로 화면에는 그대로 보이지 말고
   * resolveCallbackErrorCode → toBillingErrorMessage 문구를 쓴다.
   */
  | { kind: BillingCallbackKind.FAIL; code: string; message: string | null };

/** 결제창 복귀 주소 표지 (우리가 redirectUrl에 붙인다) */
const BILLING_PARAM = 'billing';
const INTERVAL_PARAM = 'interval';
/** 포트원은 customerKey를 붙이지 않으므로 우리가 redirectUrl에 넣는다 */
const CUSTOMER_KEY_PARAM = 'customerKey';
/** 포트원 브라우저 SDK가 복귀 주소에 붙이는 쿼리 (SDK 1.36.1 소스: billingKey·code·message·pgCode·pgMessage·billingIssueToken·paymentId) */
const BILLING_KEY_PARAM = 'billingKey';
const CODE_PARAM = 'code';
const MESSAGE_PARAM = 'message';
const PG_CODE_PARAM = 'pgCode';
const PG_MESSAGE_PARAM = 'pgMessage';
const BILLING_ISSUE_TOKEN_PARAM = 'billingIssueToken';
const PAYMENT_ID_PARAM = 'paymentId';
/** 돌아온 뒤 주소에서 지울 쿼리 (빌링키가 기록·리퍼러에 남지 않게) */
const BILLING_PARAMS = [
  BILLING_PARAM,
  INTERVAL_PARAM,
  BILLING_KEY_PARAM,
  CUSTOMER_KEY_PARAM,
  CODE_PARAM,
  MESSAGE_PARAM,
  PG_CODE_PARAM,
  PG_MESSAGE_PARAM,
  BILLING_ISSUE_TOKEN_PARAM,
  PAYMENT_ID_PARAM,
];

const RETURN_MARKER = 'return';
/** 빌링키 최대 길이 (서버 billing_customers.billing_key 제약과 같다) */
const MAX_BILLING_KEY_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 200;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_]{1,100}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
/**
 * 사용자가 결제창을 닫은 경우의 코드. 포트원은 결제사마다 취소 코드가 달라 문서·스키마에 확정된 값이 없다
 * (SDK 소스에도 취소 전용 code가 없다) — 알려진 값이 생기면 여기에 더한다. 그 전까지 취소는 PAYMENT_FAILED로 안내된다.
 */
const USER_CANCEL_CODES = new Set<string>();

const INVALID_CALLBACK_RESULT: BillingCallbackResult = {
  kind: BillingCallbackKind.FAIL,
  code: BillingErrorCode.INVALID_CALLBACK,
  message: null,
};

const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

const isValidBillingKey = (value: string | null): value is string =>
  value !== null &&
  value.length >= 1 &&
  value.length <= MAX_BILLING_KEY_LENGTH &&
  !CONTROL_CHARACTER_PATTERN.test(value);

/** 제어 문자가 없는 메시지를 200자로 자른다. 없거나 제어 문자가 있으면 null */
const readMessage = (value: string | null): string | null => {
  if (value === null || value === '' || CONTROL_CHARACTER_PATTERN.test(value)) {
    return null;
  }

  return value.slice(0, MAX_MESSAGE_LENGTH);
};

/** 실패 결과: 형식에 맞지 않는 code는 BILLING_CALLBACK_UNKNOWN_CODE */
const toBillingCallbackFailure = (
  code: string | null,
  message: string | null,
): Extract<BillingCallbackResult, { kind: BillingCallbackKind.FAIL }> => ({
  kind: BillingCallbackKind.FAIL,
  code: code !== null && ERROR_CODE_PATTERN.test(code) ? code : BILLING_CALLBACK_UNKNOWN_CODE,
  message: readMessage(message),
});

const parseSuccess = (params: URLSearchParams): BillingCallbackResult => {
  const billingKey = params.get(BILLING_KEY_PARAM);
  const customerKey = params.get(CUSTOMER_KEY_PARAM);
  const interval = params.get(INTERVAL_PARAM);

  if (
    !isValidBillingKey(billingKey) ||
    customerKey === null ||
    !isValidCustomerKey(customerKey) ||
    !isPlanInterval(interval)
  ) {
    return INVALID_CALLBACK_RESULT;
  }

  return { kind: BillingCallbackKind.SUCCESS, billingKey, customerKey, interval };
};

/**
 * 결제창에서 돌아온 주소(웹 현재 주소)를 해석한다. billing=return 표지가 없으면 NONE.
 * code가 있으면 실패다 — SDK는 실패에도 billingKey를 붙일 수 있으므로 code를 먼저 본다.
 * code가 없고 billingKey·customerKey·interval이 모두 맞으면 성공, 그 밖은 INVALID_CALLBACK.
 */
export const parseBillingCallback = (url: string): BillingCallbackResult => {
  const parsed = parseUrl(url);

  if (parsed === null) {
    return { kind: BillingCallbackKind.NONE };
  }

  const params = parsed.searchParams;

  if (params.get(BILLING_PARAM) !== RETURN_MARKER) {
    return { kind: BillingCallbackKind.NONE };
  }

  if (params.has(CODE_PARAM)) {
    return toBillingCallbackFailure(params.get(CODE_PARAM), params.get(MESSAGE_PARAM));
  }

  return parseSuccess(params);
};

/**
 * FAIL 결과의 code를 화면용 BillingErrorCode로 바꾼다.
 * 사용자 취소 → USER_CANCELED(조용히 닫음), INVALID_CALLBACK → 그대로, 그 밖 → PAYMENT_FAILED.
 */
export const resolveCallbackErrorCode = (code: string): BillingErrorCode => {
  if (USER_CANCEL_CODES.has(code)) {
    return BillingErrorCode.USER_CANCELED;
  }

  if (code === BillingErrorCode.INVALID_CALLBACK) {
    return BillingErrorCode.INVALID_CALLBACK;
  }

  return BillingErrorCode.PAYMENT_FAILED;
};

/**
 * 결제 복귀 쿼리(billing·interval·billingKey·customerKey·code·message·pgCode·pgMessage·billingIssueToken·paymentId)만 지운 URL
 * (다른 쿼리·해시 유지). URL이 아니면 입력 그대로
 */
export const stripBillingParams = (url: string): string => {
  const parsed = parseUrl(url);

  if (parsed === null) {
    return url;
  }

  if (!BILLING_PARAMS.some((name) => parsed.searchParams.has(name))) {
    return url;
  }

  for (const name of BILLING_PARAMS) {
    parsed.searchParams.delete(name);
  }

  return parsed.toString();
};

/**
 * requestIssueBillingKey의 redirectUrl: origin + pathname + `?billing=return&interval=…&customerKey=…`.
 * 포트원이 결과(billingKey 또는 code·message)를 이 주소의 쿼리로 더 붙인다.
 */
export const buildBillingReturnUrl = (
  origin: string,
  pathname: string,
  interval: PlanInterval,
  customerKey: string,
): string => {
  const url = new URL(pathname, origin);

  url.search = '';
  url.hash = '';
  url.searchParams.set(BILLING_PARAM, RETURN_MARKER);
  url.searchParams.set(INTERVAL_PARAM, interval);
  url.searchParams.set(CUSTOMER_KEY_PARAM, customerKey);

  return url.toString();
};

/** 결제창이 이동 없이 빌링키를 돌려줬을 때 직접 이동할 복귀 주소 (redirectUrl + billingKey) */
export const appendBillingKey = (returnUrl: string, billingKey: string): string => {
  const url = new URL(returnUrl);

  url.searchParams.set(BILLING_KEY_PARAM, billingKey);

  return url.toString();
};
