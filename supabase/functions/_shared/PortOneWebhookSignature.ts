import { isEqualConstantTime } from './SecretCompare.ts';

/** 전송 시각 허용 오차 (현재 시각과 이보다 더 차이 나면 거부) */
export const WEBHOOK_TOLERANCE_MS = 5 * 60 * 1000;

export interface WebhookSignatureInput {
  /** 요청 본문 원문 (파싱 전 문자열 그대로) */
  payload: string;
  /** webhook-id 헤더 */
  webhookId: string | null;
  /** webhook-timestamp 헤더 (초 단위 epoch) */
  webhookTimestamp: string | null;
  /** webhook-signature 헤더 (`v1,<base64>`를 공백으로 여러 개) */
  webhookSignature: string | null;
  /** 포트원 웹훅 시크릿 (PORTONE_WEBHOOK_SECRET, `whsec_<base64>` 또는 `<base64>`) */
  secret: string;
  nowMs: number;
}

const SECRET_PREFIX = 'whsec_';
const SIGNATURE_PREFIX = 'v1,';
/** 헤더 길이 상한 (서명 몇 개면 충분하다 — 과도한 입력으로 비교를 늘리지 못하게) */
const MAX_SIGNATURE_HEADER_LENGTH = 1024;
const MAX_WEBHOOK_ID_LENGTH = 256;
/** epoch 초: 1–12자리 정수 */
const EPOCH_SECONDS_PATTERN = /^\d{1,12}$/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const CONTROL_CHARACTER_PATTERN = /\p{Cc}/u;
const MS_PER_SECOND = 1000;

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
};

/** `whsec_<base64>` 또는 접두사 없는 `<base64>`에서 키 바이트를 꺼낸다. base64가 아니거나 비어 있으면 null */
export const decodeWebhookSecret = (secret: string): Uint8Array<ArrayBuffer> | null => {
  const encoded = secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret;

  if (encoded === '' || !BASE64_PATTERN.test(encoded)) {
    return null;
  }

  try {
    const binary = atob(encoded);

    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
};

/** base64(HMAC-SHA256(key, message)) — Web Crypto */
export const computeWebhookSignature = async (key: Uint8Array<ArrayBuffer>, message: string): Promise<string> => {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));

  return toBase64(new Uint8Array(signature));
};

/**
 * 포트원 웹훅 서명 검증 (Standard Webhooks).
 * 서명 = base64(HMAC-SHA256(키, `${webhook-id}.${webhook-timestamp}.${원문 본문}`)), 키 = 시크릿(`whsec_` 접두사가 있으면 뗀 나머지) base64를 디코드한 바이트.
 * 서명 헤더는 공백으로 구분된 여러 `v1,<서명>` 값일 수 있고 하나라도 맞으면 통과(상수 시간 비교, 모든 값을 끝까지 비교).
 * 시크릿 형식 오류(설정 오류), 헤더 없음, 해석할 수 없는 시각, 현재 시각과 5분 넘게 차이 나는 시각은 거부한다.
 */
export const verifyPortOneWebhookSignature = async (input: WebhookSignatureInput): Promise<boolean> => {
  const { payload, webhookId, webhookTimestamp, webhookSignature, secret, nowMs } = input;
  const key = decodeWebhookSecret(secret);

  if (key === null || webhookId === null || webhookTimestamp === null || webhookSignature === null) {
    return false;
  }

  if (
    webhookId === '' ||
    webhookId.length > MAX_WEBHOOK_ID_LENGTH ||
    CONTROL_CHARACTER_PATTERN.test(webhookId) ||
    webhookSignature.length > MAX_SIGNATURE_HEADER_LENGTH
  ) {
    return false;
  }

  // 서명 원문에 헤더 값을 그대로 쓰므로 앞뒤 공백도 허용하지 않는다
  if (!EPOCH_SECONDS_PATTERN.test(webhookTimestamp)) {
    return false;
  }

  if (Math.abs(nowMs - Number(webhookTimestamp) * MS_PER_SECOND) > WEBHOOK_TOLERANCE_MS) {
    return false;
  }

  const candidates = webhookSignature
    .split(' ')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(SIGNATURE_PREFIX))
    .map((value) => value.slice(SIGNATURE_PREFIX.length));

  if (candidates.length === 0) {
    return false;
  }

  const expected = await computeWebhookSignature(key, `${webhookId}.${webhookTimestamp}.${payload}`);
  let isMatched = false;

  for (const candidate of candidates) {
    isMatched = isEqualConstantTime(expected, candidate) || isMatched;
  }

  return isMatched;
};
