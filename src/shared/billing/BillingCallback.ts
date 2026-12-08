import { BillingCallbackKind } from './BillingCallbackKind';
import { BillingErrorCode } from './BillingErrorCode';
import { isValidCustomerKey } from './CustomerKeyRule';
import type { PlanInterval } from './PlanInterval';
import { isPlanInterval } from './PlanIntervalGuard';

/** 실패 주소에 형식에 맞는 code가 없을 때 쓰는 코드 */
export const BILLING_CALLBACK_UNKNOWN_CODE = 'UNKNOWN_CALLBACK_ERROR';

export type BillingCallbackResult =
  | { kind: BillingCallbackKind.NONE }
  | { kind: BillingCallbackKind.SUCCESS; authKey: string; customerKey: string; interval: PlanInterval }
  /**
   * code: 토스 오류 코드(예: PAY_PROCESS_CANCELED) 또는 우리 코드(INVALID_CALLBACK, BILLING_CALLBACK_UNKNOWN_CODE).
   * message: 토스가 붙인 설명 원문(정리·200자 제한). 누구나 주소에 넣을 수 있는 값이므로 화면에는 그대로 보이지 말고
   * resolveCallbackErrorCode → toBillingErrorMessage 문구를 쓴다.
   */
  | { kind: BillingCallbackKind.FAIL; code: string; message: string | null };

/** 결제 성공·실패 주소 구분 쿼리 (우리가 successUrl/failUrl에 붙인다) */
const BILLING_PARAM = 'billing';
const INTERVAL_PARAM = 'interval';
/** 토스가 성공 주소에 붙이는 쿼리 */
const AUTH_KEY_PARAM = 'authKey';
const CUSTOMER_KEY_PARAM = 'customerKey';
/** 토스가 실패 주소에 붙이는 쿼리 (문서 기준 가정) */
const CODE_PARAM = 'code';
const MESSAGE_PARAM = 'message';

/** 결제 복귀 주소의 쿼리 — 돌아온 뒤 주소에서 지운다 (authKey가 기록·리퍼러에 남지 않게). 소개 페이지의 이전 주소 판정도 쓴다 (F21) */
export const BILLING_RETURN_PARAMS: readonly string[] = [
  BILLING_PARAM,
  INTERVAL_PARAM,
  AUTH_KEY_PARAM,
  CUSTOMER_KEY_PARAM,
  CODE_PARAM,
  MESSAGE_PARAM,
];

const SUCCESS_MARKER = 'success';
const FAIL_MARKER = 'fail';
const MAX_AUTH_KEY_LENGTH = 300;
const MAX_MESSAGE_LENGTH = 200;
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_]{1,100}$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
/** 사용자가 결제창을 닫은 경우의 토스 코드 */
const USER_CANCEL_CODES = new Set(['PAY_PROCESS_CANCELED', 'USER_CANCEL']);

const MARKERS: Record<BillingCallbackKind.SUCCESS | BillingCallbackKind.FAIL, string> = {
  [BillingCallbackKind.SUCCESS]: SUCCESS_MARKER,
  [BillingCallbackKind.FAIL]: FAIL_MARKER,
};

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

const isValidAuthKey = (value: string | null): value is string =>
  value !== null &&
  value.length >= 1 &&
  value.length <= MAX_AUTH_KEY_LENGTH &&
  !CONTROL_CHARACTER_PATTERN.test(value);

/** 제어 문자가 없는 메시지를 200자로 자른다. 없거나 제어 문자가 있으면 null */
const readMessage = (value: string | null): string | null => {
  if (value === null || value === '' || CONTROL_CHARACTER_PATTERN.test(value)) {
    return null;
  }

  return value.slice(0, MAX_MESSAGE_LENGTH);
};

const parseFail = (params: URLSearchParams): BillingCallbackResult => {
  const code = params.get(CODE_PARAM);

  return {
    kind: BillingCallbackKind.FAIL,
    code: code !== null && ERROR_CODE_PATTERN.test(code) ? code : BILLING_CALLBACK_UNKNOWN_CODE,
    message: readMessage(params.get(MESSAGE_PARAM)),
  };
};

const parseSuccess = (params: URLSearchParams): BillingCallbackResult => {
  const authKey = params.get(AUTH_KEY_PARAM);
  const customerKey = params.get(CUSTOMER_KEY_PARAM);
  const interval = params.get(INTERVAL_PARAM);

  if (
    !isValidAuthKey(authKey) ||
    customerKey === null ||
    !isValidCustomerKey(customerKey) ||
    !isPlanInterval(interval)
  ) {
    return INVALID_CALLBACK_RESULT;
  }

  return { kind: BillingCallbackKind.SUCCESS, authKey, customerKey, interval };
};

/** 결제창에서 돌아온 주소(웹 현재 주소)를 해석한다. billing=success|fail 마커가 없으면 NONE */
export const parseBillingCallback = (url: string): BillingCallbackResult => {
  const parsed = parseUrl(url);

  if (parsed === null) {
    return { kind: BillingCallbackKind.NONE };
  }

  const params = parsed.searchParams;
  const marker = params.get(BILLING_PARAM);

  if (marker === FAIL_MARKER) {
    return parseFail(params);
  }

  if (marker === SUCCESS_MARKER) {
    return parseSuccess(params);
  }

  return { kind: BillingCallbackKind.NONE };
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

/** billing·interval·authKey·customerKey·code·message 쿼리만 지운 URL (다른 쿼리·해시 유지). URL이 아니면 입력 그대로 */
export const stripBillingParams = (url: string): string => {
  const parsed = parseUrl(url);

  if (parsed === null) {
    return url;
  }

  if (!BILLING_RETURN_PARAMS.some((name) => parsed.searchParams.has(name))) {
    return url;
  }

  for (const name of BILLING_RETURN_PARAMS) {
    parsed.searchParams.delete(name);
  }

  return parsed.toString();
};

/**
 * requestBillingAuth의 successUrl/failUrl: origin + pathname + `?billing=success|fail&interval=…`.
 * NONE을 주면 던진다 (호출 실수).
 */
export const buildBillingReturnUrl = (
  origin: string,
  pathname: string,
  kind: BillingCallbackKind,
  interval: PlanInterval,
): string => {
  if (kind === BillingCallbackKind.NONE) {
    throw new Error('결제 복귀 주소에는 성공·실패 종류가 필요합니다.');
  }

  const url = new URL(pathname, origin);

  url.search = '';
  url.hash = '';
  url.searchParams.set(BILLING_PARAM, MARKERS[kind]);
  url.searchParams.set(INTERVAL_PARAM, interval);

  return url.toString();
};
