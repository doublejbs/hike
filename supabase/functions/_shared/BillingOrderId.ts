import { toKstParts } from './KstCalendar.ts';

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
/** 토스 orderId 규칙: 6–64자, 영문 대소문자·숫자와 `-_=` */
const ORDER_ID_PATTERN = /^[A-Za-z0-9\-_=]{6,64}$/;
const ORDER_ID_PREFIX = 'rl';
/** 시도 번호 상한 (0–9). 실제 할당은 DB 선점 RPC가 하고 같은 상한(9)을 쓴다 */
const MAX_ATTEMPT = 9;
const YEAR_DIGITS = 4;
const TWO_DIGITS = 2;

const padNumber = (value: number, length: number): string => String(value).padStart(length, '0');

/** UTC 시각의 KST 날짜를 yyyymmdd로 */
const formatKstDate = (date: Date): string => {
  const parts = toKstParts(date.getTime());

  return `${padNumber(parts.year, YEAR_DIGITS)}${padNumber(parts.month + 1, TWO_DIGITS)}${padNumber(parts.day, TWO_DIGITS)}`;
};

/**
 * 주문번호에서 시도 번호를 뺀 앞부분: `rl_<userId 하이픈 제거 32자 소문자>_<주기 시작 yyyymmdd(KST)>_`.
 * 선점 RPC(claim_first_payment·claim_renewal_payment)가 이 앞부분으로 같은 날 주문 수를 세어 시도 번호를 붙인다.
 * 잘못된 uuid, 잘못된 날짜는 던진다.
 */
export const buildOrderIdPrefix = (userId: string, periodStart: Date): string => {
  if (!UUID_PATTERN.test(userId)) {
    throw new Error('사용자 ID가 UUID 형식이 아닙니다.');
  }

  if (!Number.isFinite(periodStart.getTime())) {
    throw new RangeError('주기 시작 시각이 올바르지 않습니다.');
  }

  const compactUserId = userId.replace(/-/g, '').toLowerCase();

  return `${ORDER_ID_PREFIX}_${compactUserId}_${formatKstDate(periodStart)}_`;
};

/**
 * 청구 주문번호: `rl_<userId 하이픈 제거 32자 소문자>_<주기 시작 yyyymmdd(KST)>_<시도 번호>` (46자).
 * 같은 주기·같은 시도는 같은 값이라 payments.order_id 유일 제약으로 중복 청구를 막는다.
 * 잘못된 uuid, 0–9 정수가 아닌 attempt, 잘못된 날짜는 던진다.
 */
export const buildOrderId = (userId: string, periodStart: Date, attempt: number): string => {
  if (!Number.isInteger(attempt) || attempt < 0 || attempt > MAX_ATTEMPT) {
    throw new RangeError('시도 번호는 0–9 정수여야 합니다.');
  }

  return `${buildOrderIdPrefix(userId, periodStart)}${attempt}`;
};

/**
 * 토스 Idempotency-Key: 주문번호 기반의 결정적 값 (토스 문서: 모든 POST API, 최대 300자, 15일 유효).
 * 주문번호는 선점마다 새로 정해지므로 같은 키에 다른 본문이 실리는 일이 없다.
 */
export const buildIssueIdempotencyKey = (orderId: string): string => `issue-${orderId}`;

export const buildChargeIdempotencyKey = (orderId: string): string => `charge-${orderId}`;

/** 토스 orderId 형식인지 (6–64자, `A-Za-z0-9-_=`) */
export const isValidOrderId = (value: string): boolean =>
  typeof value === 'string' && ORDER_ID_PATTERN.test(value);
