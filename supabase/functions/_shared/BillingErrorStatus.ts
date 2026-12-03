import { BillingErrorCode } from './BillingErrorCode.ts';

const ERROR_STATUS: Partial<Record<BillingErrorCode, number>> = {
  [BillingErrorCode.INVALID_REQUEST]: 400,
  [BillingErrorCode.UNAUTHORIZED]: 401,
  [BillingErrorCode.CARD_REJECTED]: 402,
  [BillingErrorCode.PAYMENT_FAILED]: 402,
  [BillingErrorCode.CUSTOMER_KEY_MISMATCH]: 403,
  [BillingErrorCode.ALREADY_SUBSCRIBED]: 409,
  [BillingErrorCode.NOT_SUBSCRIBED]: 409,
  [BillingErrorCode.NOT_CONFIGURED]: 503,
};
const DEFAULT_ERROR_STATUS = 500;

/** 오류 코드별 HTTP 상태 (그 밖의 코드는 500) */
export const resolveErrorStatus = (code: BillingErrorCode): number => ERROR_STATUS[code] ?? DEFAULT_ERROR_STATUS;
