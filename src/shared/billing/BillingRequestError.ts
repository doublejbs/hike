import { isRecord } from '../util/TypeGuard';
import { BillingErrorCode } from './BillingErrorCode';
import { normalizeBillingErrorCode, toBillingErrorMessage } from './BillingErrorMessage';

/** 사용자 취소처럼 안내 문구가 없는 코드의 Error.message */
const SILENT_MESSAGE = '결제를 취소했습니다.';

/**
 * 결제 요청 실패. 정해진 코드(BillingErrorCode)와 한글 문구만 담는다 —
 * 서버·포트원·결제사 원문, 빌링키·customerKey는 넣지 않는다.
 */
export class BillingRequestError extends Error {
  readonly code: BillingErrorCode;

  constructor(code: BillingErrorCode) {
    super(toBillingErrorMessage(code) ?? SILENT_MESSAGE);
    this.name = 'BillingRequestError';
    this.code = code;
  }
}

/**
 * 실패의 코드. BillingRequestError가 아니어도 `code` 속성이 정해진 코드면 그 값(contextBridge를 건너며 클래스가 사라진 경우),
 * 그 밖은 UNKNOWN.
 */
export const toBillingErrorCode = (error: unknown): BillingErrorCode => {
  if (error instanceof BillingRequestError) {
    return error.code;
  }

  return isRecord(error) ? normalizeBillingErrorCode(error.code) : BillingErrorCode.UNKNOWN;
};
