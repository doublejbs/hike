import { BillingErrorCode } from './BillingErrorCode';

const MESSAGES: Record<BillingErrorCode, string | null> = {
  [BillingErrorCode.ALREADY_SUBSCRIBED]: '이미 구독 중입니다. 구독 상태를 새로 고쳐 주세요.',
  [BillingErrorCode.NOT_SUBSCRIBED]: '진행 중인 구독이 없습니다.',
  [BillingErrorCode.INVALID_REQUEST]: '요청이 올바르지 않습니다. 다시 시도해 주세요.',
  [BillingErrorCode.INVALID_CALLBACK]: '결제 정보를 확인하지 못했습니다. 처음부터 다시 시도해 주세요.',
  [BillingErrorCode.CUSTOMER_KEY_MISMATCH]:
    '결제 정보가 현재 계정과 맞지 않습니다. 다시 로그인한 뒤 시도해 주세요.',
  [BillingErrorCode.CARD_REJECTED]: '카드사에서 결제를 거절했습니다. 다른 카드로 다시 시도해 주세요.',
  [BillingErrorCode.PAYMENT_FAILED]: '결제를 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  [BillingErrorCode.USER_CANCELED]: null,
  [BillingErrorCode.NOT_CONFIGURED]: '결제가 아직 준비되지 않았습니다.',
  [BillingErrorCode.UNAUTHORIZED]: '로그인이 필요합니다. 다시 로그인해 주세요.',
  [BillingErrorCode.NETWORK]: '서버에 연결할 수 없습니다. 네트워크 연결을 확인해 주세요.',
  [BillingErrorCode.UNKNOWN]: '알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
};

const KNOWN_CODES = new Set<string>(Object.values(BillingErrorCode));

/** 오류 코드별 한글 안내 문구. 사용자 취소(USER_CANCELED)는 null — 안내 없이 조용히 닫는다 */
export const toBillingErrorMessage = (code: BillingErrorCode): string | null => MESSAGES[code];

/** 서버가 내려준 값(`{ code }`의 code)을 BillingErrorCode로. 알 수 없는 값은 UNKNOWN */
export const normalizeBillingErrorCode = (value: unknown): BillingErrorCode =>
  typeof value === 'string' && KNOWN_CODES.has(value)
    ? (value as BillingErrorCode)
    : BillingErrorCode.UNKNOWN;
