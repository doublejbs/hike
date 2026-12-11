import { toKstParts } from './KstCalendar.ts';

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
/** payments.order_id DB 제약과 같은 형식: 6–64자, 영문 대소문자·숫자와 `-_=` */
const ORDER_ID_PATTERN = /^[A-Za-z0-9\-_=]{6,64}$/;
const ORDER_ID_PREFIX = 'rl';
/** 시도 번호 상한 (0–9). 실제 할당은 DB 선점 RPC가 하고 같은 상한(9)을 쓴다 */
const MAX_ATTEMPT = 9;
const YEAR_DIGITS = 4;
const TWO_DIGITS = 2;
const BASE36_RADIX = 36;
/** 128비트 UUID의 base36 최대 길이 (36^25 > 2^128) */
const USER_ID_BASE36_LENGTH = 25;

const padNumber = (value: number, length: number): string => String(value).padStart(length, '0');

/** UTC 시각의 KST 날짜를 yyyymmdd로 */
const formatKstDate = (date: Date): string => {
  const parts = toKstParts(date.getTime());

  return `${padNumber(parts.year, YEAR_DIGITS)}${padNumber(parts.month + 1, TWO_DIGITS)}${padNumber(parts.day, TWO_DIGITS)}`;
};

/** UUID(128비트)를 base36 소문자 25자로 (앞을 0으로 채운다) */
const toUserIdBase36 = (userId: string): string => {
  const hex = userId.replace(/-/g, '').toLowerCase();
  const value = BigInt(`0x${hex}`);

  return value.toString(BASE36_RADIX).padStart(USER_ID_BASE36_LENGTH, '0');
};

/**
 * 주문번호에서 시도 번호를 뺀 앞부분: `rl<userId를 base36으로 바꾼 25자><주기 시작 yyyymmdd(KST)>` (35자, 소문자·숫자만).
 * 앞부분 길이가 늘 같으므로 선점 RPC(claim_first_payment·claim_renewal_payment)가 이 앞부분으로(starts_with) 같은 날 주문 수를 세어
 * 시도 번호를 붙여도 다른 사용자·다른 날의 주문과 섞이지 않는다. 잘못된 uuid, 잘못된 날짜는 던진다.
 */
export const buildOrderIdPrefix = (userId: string, periodStart: Date): string => {
  if (!UUID_PATTERN.test(userId)) {
    throw new Error('사용자 ID가 UUID 형식이 아닙니다.');
  }

  if (!Number.isFinite(periodStart.getTime())) {
    throw new RangeError('주기 시작 시각이 올바르지 않습니다.');
  }

  return `${ORDER_ID_PREFIX}${toUserIdBase36(userId)}${formatKstDate(periodStart)}`;
};

/**
 * 청구 주문번호(= 포트원 paymentId): `rl<userId base36 25자><주기 시작 yyyymmdd(KST)><시도 번호>` (36자).
 * 결제사 공통 제한(40자 이하, 영숫자)에 맞춘다. 같은 주기·같은 시도는 같은 값이라 payments.order_id 유일 제약과
 * 포트원의 paymentId 단일 결제(다시 보내면 ALREADY_PAID)로 중복 청구를 막는다.
 * 잘못된 uuid, 0–9 정수가 아닌 attempt, 잘못된 날짜는 던진다.
 */
export const buildOrderId = (userId: string, periodStart: Date, attempt: number): string => {
  if (!Number.isInteger(attempt) || attempt < 0 || attempt > MAX_ATTEMPT) {
    throw new RangeError('시도 번호는 0–9 정수여야 합니다.');
  }

  return `${buildOrderIdPrefix(userId, periodStart)}${attempt}`;
};

/** payments.order_id 형식인지 (6–64자, `A-Za-z0-9-_=` — 새로 만드는 값은 소문자·숫자 36자) */
export const isValidOrderId = (value: string): boolean =>
  typeof value === 'string' && ORDER_ID_PATTERN.test(value);
