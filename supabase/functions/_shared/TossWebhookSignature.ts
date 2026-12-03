import { KST_OFFSET_MS } from './KstCalendar.ts';
import { isEqualConstantTime } from './SecretCompare.ts';

/** 전송 시각 허용 오차 (현재 시각과 이보다 더 차이 나면 거부) */
export const WEBHOOK_TOLERANCE_MS = 5 * 60 * 1000;

export interface WebhookSignatureInput {
  /** 요청 본문 원문 (파싱 전 문자열 그대로) */
  payload: string;
  /** tosspayments-webhook-signature 헤더 */
  signatureHeader: string | null;
  /** tosspayments-webhook-transmission-time 헤더 */
  transmissionTime: string | null;
  /** 토스페이먼츠 웹훅 보안 키 (TOSS_WEBHOOK_SECURITY_KEY) */
  securityKey: string;
  nowMs: number;
}

const SIGNATURE_PREFIX = 'v1:';
/** 헤더 길이 상한 (서명 몇 개면 충분하다 — 과도한 입력으로 비교를 늘리지 못하게) */
const MAX_HEADER_LENGTH = 1024;
const MAX_TIME_LENGTH = 64;
/** epoch 숫자: 1–16자리 정수 */
const EPOCH_PATTERN = /^\d{1,16}$/;
/** 이 값보다 작으면 epoch 초, 크거나 같으면 밀리초로 본다 (1e11초 ≈ 서기 5138년, 1e11밀리초 ≈ 1973년) */
const EPOCH_SECONDS_LIMIT = 1e11;
const MS_PER_SECOND = 1000;
/**
 * ISO 8601 날짜·시각: `YYYY-MM-DD(T| )hh:mm:ss[.f{1,9}][Z|±hh:mm|±hhmm]`.
 * 중첩 반복이 없어 입력 길이에 선형이다.
 */
const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?([Zz]|[+-]\d{2}:?\d{2})?$/;
const OFFSET_PATTERN = /^([+-])(\d{2}):?(\d{2})$/;
const MAX_OFFSET_HOURS = 14;
const MINUTES_PER_HOUR = 60;
const MS_PER_MINUTE = 60 * 1000;
const MILLIS_DIGITS = 3;
const MAX_HOUR = 23;
const MAX_MINUTE = 59;
const MAX_SECOND = 59;
const MAX_MONTH = 12;

/** 오프셋 문자열을 ms로. 없으면 KST, 해석할 수 없으면 null */
const parseOffset = (text: string | undefined): number | null => {
  if (text === undefined) {
    return KST_OFFSET_MS;
  }

  if (text === 'Z' || text === 'z') {
    return 0;
  }

  const match = OFFSET_PATTERN.exec(text);

  if (match === null) {
    return null;
  }

  const hours = Number(match[2]);
  const minutes = Number(match[3]);

  if (hours > MAX_OFFSET_HOURS || minutes > MAX_MINUTE) {
    return null;
  }

  const sign = match[1] === '-' ? -1 : 1;

  return sign * (hours * MINUTES_PER_HOUR + minutes) * MS_PER_MINUTE;
};

const parseIsoTime = (text: string): number | null => {
  const match = ISO_PATTERN.exec(text);

  if (match === null) {
    return null;
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fractionText, offsetText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const millisecond = Number((fractionText ?? '').padEnd(MILLIS_DIGITS, '0').slice(0, MILLIS_DIGITS));
  const offsetMs = parseOffset(offsetText);

  if (
    offsetMs === null ||
    month < 1 ||
    month > MAX_MONTH ||
    hour > MAX_HOUR ||
    minute > MAX_MINUTE ||
    second > MAX_SECOND
  ) {
    return null;
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (day < 1 || day > daysInMonth) {
    return null;
  }

  return Date.UTC(year, month - 1, day, hour, minute, second, millisecond) - offsetMs;
};

/**
 * 전송 시각 헤더를 epoch ms로. 형식을 문서로 확정하지 못해 다음을 모두 받는다:
 * ISO 8601(오프셋이 없으면 KST로 해석), epoch 초·밀리초 숫자 문자열(앞뒤 공백 허용). 해석할 수 없으면 null.
 */
export const parseTransmissionTime = (text: string): number | null => {
  const trimmed = text.trim();

  if (trimmed === '' || trimmed.length > MAX_TIME_LENGTH) {
    return null;
  }

  if (EPOCH_PATTERN.test(trimmed)) {
    const value = Number(trimmed);

    return value < EPOCH_SECONDS_LIMIT ? value * MS_PER_SECOND : value;
  }

  return parseIsoTime(trimmed);
};

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
};

/** base64(HMAC-SHA256(message, key)) — Web Crypto */
const computeSignature = async (message: string, key: string): Promise<string> => {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));

  return toBase64(new Uint8Array(signature));
};

/**
 * 토스페이먼츠 웹훅 서명 검증. 서명 = base64(HMAC-SHA256(`${payload}:${transmissionTime}`, securityKey)).
 * 헤더는 쉼표로 구분된 여러 `v1:<서명>` 값일 수 있고 하나라도 맞으면 통과(상수 시간 비교, 모든 값을 끝까지 비교).
 * 빈 보안 키, 헤더·시각 없음, 해석할 수 없는 시각, 현재 시각과 5분 넘게 차이 나는 시각은 거부한다.
 */
export const verifyTossWebhookSignature = async (input: WebhookSignatureInput): Promise<boolean> => {
  const { payload, signatureHeader, transmissionTime, securityKey, nowMs } = input;

  if (securityKey === '' || signatureHeader === null || transmissionTime === null) {
    return false;
  }

  if (signatureHeader.length > MAX_HEADER_LENGTH) {
    return false;
  }

  const sentAtMs = parseTransmissionTime(transmissionTime);

  if (sentAtMs === null || Math.abs(nowMs - sentAtMs) > WEBHOOK_TOLERANCE_MS) {
    return false;
  }

  const candidates = signatureHeader
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(SIGNATURE_PREFIX))
    .map((value) => value.slice(SIGNATURE_PREFIX.length));

  if (candidates.length === 0) {
    return false;
  }

  const expected = await computeSignature(`${payload}:${transmissionTime}`, securityKey);
  let isMatched = false;

  for (const candidate of candidates) {
    isMatched = isEqualConstantTime(expected, candidate) || isMatched;
  }

  return isMatched;
};
