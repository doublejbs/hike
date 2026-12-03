import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  WEBHOOK_TOLERANCE_MS,
  parseTransmissionTime,
  verifyTossWebhookSignature,
} from '../supabase/functions/_shared/TossWebhookSignature.ts';

const SECURITY_KEY = 'fake-webhook-security-key-for-tests';
const PAYLOAD = JSON.stringify({ eventType: 'BILLING_DELETED', data: { billingKey: 'fake_billing_key' } });
const TRANSMISSION_TIME = '2026-12-03T10:00:00.000+09:00';
const NOW_MS = Date.parse(TRANSMISSION_TIME);

/** node:crypto로 계산한 기대 서명 (구현과 독립된 기준) */
const sign = (payload: string, time: string, key: string = SECURITY_KEY): string =>
  createHmac('sha256', key).update(`${payload}:${time}`).digest('base64');

const verify = (overrides: Partial<Parameters<typeof verifyTossWebhookSignature>[0]> = {}) =>
  verifyTossWebhookSignature({
    payload: PAYLOAD,
    signatureHeader: `v1:${sign(PAYLOAD, TRANSMISSION_TIME)}`,
    transmissionTime: TRANSMISSION_TIME,
    securityKey: SECURITY_KEY,
    nowMs: NOW_MS,
    ...overrides,
  });

describe('verifyTossWebhookSignature', () => {
  it('올바른 서명이면 통과한다', async () => {
    await expect(verify()).resolves.toBe(true);
  });

  it('쉼표로 여러 값이 오면 하나만 맞아도 통과한다', async () => {
    const valid = sign(PAYLOAD, TRANSMISSION_TIME);

    await expect(verify({ signatureHeader: `v1:AAAA, v1:${valid}` })).resolves.toBe(true);
    await expect(verify({ signatureHeader: `v1:${valid},v1:BBBB` })).resolves.toBe(true);
  });

  it('v1: 접두사가 없는 값은 쓰지 않는다', async () => {
    const valid = sign(PAYLOAD, TRANSMISSION_TIME);

    await expect(verify({ signatureHeader: valid })).resolves.toBe(false);
    await expect(verify({ signatureHeader: `v2:${valid}` })).resolves.toBe(false);
  });

  it('본문·시각·키가 다르면 거부한다', async () => {
    await expect(verify({ payload: `${PAYLOAD} ` })).resolves.toBe(false);
    await expect(
      verify({ signatureHeader: `v1:${sign(PAYLOAD, TRANSMISSION_TIME, 'other-key')}` }),
    ).resolves.toBe(false);
    await expect(verify({ transmissionTime: '2026-12-03T10:00:01.000+09:00' })).resolves.toBe(false);
  });

  it('빈 보안 키·헤더 없음·시각 없음은 거부한다', async () => {
    await expect(
      verify({ securityKey: '', signatureHeader: `v1:${sign(PAYLOAD, TRANSMISSION_TIME, '')}` }),
    ).resolves.toBe(false);
    await expect(verify({ signatureHeader: null })).resolves.toBe(false);
    await expect(verify({ signatureHeader: '' })).resolves.toBe(false);
    await expect(verify({ transmissionTime: null })).resolves.toBe(false);
  });

  it('전송 시각이 5분 넘게 차이 나면 거부한다 (정확히 5분은 허용)', async () => {
    expect(WEBHOOK_TOLERANCE_MS).toBe(5 * 60 * 1000);
    await expect(verify({ nowMs: NOW_MS + WEBHOOK_TOLERANCE_MS })).resolves.toBe(true);
    await expect(verify({ nowMs: NOW_MS - WEBHOOK_TOLERANCE_MS })).resolves.toBe(true);
    await expect(verify({ nowMs: NOW_MS + WEBHOOK_TOLERANCE_MS + 1 })).resolves.toBe(false);
    await expect(verify({ nowMs: NOW_MS - WEBHOOK_TOLERANCE_MS - 1 })).resolves.toBe(false);
  });

  it('해석할 수 없는 시각은 서명이 맞아도 거부한다', async () => {
    const time = 'yesterday';

    await expect(
      verify({ transmissionTime: time, signatureHeader: `v1:${sign(PAYLOAD, time)}` }),
    ).resolves.toBe(false);
  });

  it('epoch 초·밀리초 문자열 시각도 받는다 (서명에는 원문을 쓴다)', async () => {
    const seconds = String(NOW_MS / 1000);
    const millis = String(NOW_MS);

    await expect(
      verify({ transmissionTime: seconds, signatureHeader: `v1:${sign(PAYLOAD, seconds)}` }),
    ).resolves.toBe(true);
    await expect(
      verify({ transmissionTime: millis, signatureHeader: `v1:${sign(PAYLOAD, millis)}` }),
    ).resolves.toBe(true);
  });

  it('지나치게 긴 헤더는 거부한다', async () => {
    const valid = sign(PAYLOAD, TRANSMISSION_TIME);

    await expect(verify({ signatureHeader: `${'v1:AAAA,'.repeat(2000)}v1:${valid}` })).resolves.toBe(false);
  });
});

describe('parseTransmissionTime', () => {
  it.each([
    ['2026-12-03T10:00:00+09:00', Date.parse('2026-12-03T01:00:00Z')],
    ['2026-12-03T01:00:00Z', Date.parse('2026-12-03T01:00:00Z')],
    ['2026-12-03T01:00:00z', Date.parse('2026-12-03T01:00:00Z')],
    ['2026-12-03T10:00:00+0900', Date.parse('2026-12-03T01:00:00Z')],
    ['2026-12-03T10:00:00', Date.parse('2026-12-03T01:00:00Z')],
    ['2026-12-03 10:00:00', Date.parse('2026-12-03T01:00:00Z')],
    ['2026-12-03T10:00:00.123456', Date.parse('2026-12-03T01:00:00.123Z')],
    ['2026-12-03T10:00:00.5-03:00', Date.parse('2026-12-03T13:00:00.500Z')],
    ['1796000000', 1796000000 * 1000],
    ['1796000000123', 1796000000123],
    [' 1796000000 ', 1796000000 * 1000],
  ])('%s', (text, expected) => {
    expect(parseTransmissionTime(text)).toBe(expected);
  });

  it.each([
    '',
    'yesterday',
    '2026-13-01T00:00:00',
    '2026-02-30T00:00:00',
    '2026-12-03T24:00:00',
    '2026-12-03T10:60:00',
    '2026-12-03',
    '2026-12-03T10:00:00+25:00',
    '-1796000000',
    '1.5',
    '12345678901234567890',
    '2026-12-03T10:00:00.1234567890',
  ])('해석 불가: %s', (text) => {
    expect(parseTransmissionTime(text)).toBeNull();
  });
});
