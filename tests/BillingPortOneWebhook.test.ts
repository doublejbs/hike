import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  WEBHOOK_TOLERANCE_MS,
  decodeWebhookSecret,
  verifyPortOneWebhookSignature,
} from '../supabase/functions/_shared/PortOneWebhookSignature.ts';

const SECRET_BYTES = Buffer.from('fake-portone-webhook-secret-bytes-for-tests');
const SECRET = `whsec_${SECRET_BYTES.toString('base64')}`;
const PAYLOAD = JSON.stringify({
  type: 'BillingKey.Deleted',
  timestamp: '2026-12-03T01:00:00Z',
  data: { storeId: 'store-11111111-2222-3333-4444-555555555555', billingKey: 'fake_billing_key' },
});
const WEBHOOK_ID = 'msg_2fake0webhook0id';
const NOW_MS = Date.parse('2026-12-03T01:00:00Z');
const TIMESTAMP = String(NOW_MS / 1000);

/** node:crypto로 계산한 기대 서명 (구현과 독립된 기준 — Standard Webhooks) */
const sign = (payload: string, id: string, timestamp: string, key: Buffer = SECRET_BYTES): string =>
  createHmac('sha256', key).update(`${id}.${timestamp}.${payload}`).digest('base64');

const verify = (overrides: Partial<Parameters<typeof verifyPortOneWebhookSignature>[0]> = {}) =>
  verifyPortOneWebhookSignature({
    payload: PAYLOAD,
    webhookId: WEBHOOK_ID,
    webhookTimestamp: TIMESTAMP,
    webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, TIMESTAMP)}`,
    secret: SECRET,
    nowMs: NOW_MS,
    ...overrides,
  });

describe('verifyPortOneWebhookSignature', () => {
  it('올바른 서명이면 통과한다', async () => {
    await expect(verify()).resolves.toBe(true);
  });

  it('공백으로 여러 서명이 오면 하나만 맞아도 통과한다', async () => {
    const valid = sign(PAYLOAD, WEBHOOK_ID, TIMESTAMP);

    await expect(verify({ webhookSignature: `v1,AAAA v1,${valid}` })).resolves.toBe(true);
    await expect(verify({ webhookSignature: `v1,${valid} v1,BBBB` })).resolves.toBe(true);
  });

  it('v1, 접두사가 없는 값은 쓰지 않는다', async () => {
    const valid = sign(PAYLOAD, WEBHOOK_ID, TIMESTAMP);

    await expect(verify({ webhookSignature: valid })).resolves.toBe(false);
    await expect(verify({ webhookSignature: `v2,${valid}` })).resolves.toBe(false);
  });

  it('틀린 서명·다른 본문·다른 webhook-id·다른 키는 거부한다', async () => {
    await expect(verify({ webhookSignature: 'v1,AAAA' })).resolves.toBe(false);
    await expect(verify({ payload: `${PAYLOAD} ` })).resolves.toBe(false);
    await expect(verify({ webhookId: 'msg_other' })).resolves.toBe(false);
    await expect(
      verify({ webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, TIMESTAMP, Buffer.from('other-key'))}` }),
    ).resolves.toBe(false);
  });

  it('전송 시각이 5분 넘게 차이 나면 거부한다 (앞뒤 모두)', async () => {
    const oldTimestamp = String((NOW_MS - WEBHOOK_TOLERANCE_MS - 1000) / 1000);
    const futureTimestamp = String((NOW_MS + WEBHOOK_TOLERANCE_MS + 1000) / 1000);

    await expect(
      verify({ webhookTimestamp: oldTimestamp, webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, oldTimestamp)}` }),
    ).resolves.toBe(false);
    await expect(
      verify({ webhookTimestamp: futureTimestamp, webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, futureTimestamp)}` }),
    ).resolves.toBe(false);
  });

  it('5분 안이면 통과한다', async () => {
    const recent = String((NOW_MS - WEBHOOK_TOLERANCE_MS + 1000) / 1000);

    await expect(
      verify({ webhookTimestamp: recent, webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, recent)}` }),
    ).resolves.toBe(true);
  });

  it('초 단위 정수가 아닌 시각은 거부한다', async () => {
    for (const timestamp of ['2026-12-03T01:00:00Z', `${TIMESTAMP}.5`, ` ${TIMESTAMP}`, '', String(NOW_MS) + '000000']) {
      await expect(
        verify({ webhookTimestamp: timestamp, webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, timestamp)}` }),
      ).resolves.toBe(false);
    }
  });

  it('헤더가 없으면 거부한다', async () => {
    await expect(verify({ webhookId: null })).resolves.toBe(false);
    await expect(verify({ webhookTimestamp: null })).resolves.toBe(false);
    await expect(verify({ webhookSignature: null })).resolves.toBe(false);
  });

  it('너무 긴 서명 헤더는 거부한다', async () => {
    const valid = sign(PAYLOAD, WEBHOOK_ID, TIMESTAMP);

    await expect(verify({ webhookSignature: `${'v1,AAAA '.repeat(200)}v1,${valid}` })).resolves.toBe(false);
  });

  it('밀리초(13자리) webhook-timestamp는 거부한다', async () => {
    const millis = String(NOW_MS);

    expect(millis).toHaveLength(13);
    await expect(
      verify({ webhookTimestamp: millis, webhookSignature: `v1,${sign(PAYLOAD, WEBHOOK_ID, millis)}` }),
    ).resolves.toBe(false);
  });

  it('접두사 없는 base64 시크릿도 같은 키로 검증한다', async () => {
    await expect(verify({ secret: SECRET_BYTES.toString('base64') })).resolves.toBe(true);
  });

  it('시크릿 형식이 틀리면(base64 아님·빈 값) 설정 오류로 거부한다', async () => {
    const valid = `v1,${sign(PAYLOAD, WEBHOOK_ID, TIMESTAMP)}`;

    await expect(verify({ secret: '***not base64***', webhookSignature: valid })).resolves.toBe(false);
    await expect(verify({ secret: 'whsec_***not base64***', webhookSignature: valid })).resolves.toBe(false);
    await expect(verify({ secret: 'whsec_', webhookSignature: valid })).resolves.toBe(false);
    await expect(verify({ secret: '', webhookSignature: valid })).resolves.toBe(false);
  });
});

describe('decodeWebhookSecret', () => {
  it('whsec_ 뒤 base64를 키 바이트로 바꾼다', () => {
    expect(Buffer.from(decodeWebhookSecret(SECRET) ?? new Uint8Array()).equals(SECRET_BYTES)).toBe(true);
  });

  it('접두사 없는 base64도 키 바이트로 바꾼다', () => {
    expect(Buffer.from(decodeWebhookSecret(SECRET_BYTES.toString('base64')) ?? new Uint8Array()).equals(SECRET_BYTES)).toBe(
      true,
    );
  });

  it('형식이 틀리면 null', () => {
    expect(decodeWebhookSecret('whsec_abc')).toBeNull();
    expect(decodeWebhookSecret('abc')).toBeNull();
    expect(decodeWebhookSecret('whsec_')).toBeNull();
    expect(decodeWebhookSecret('')).toBeNull();
    expect(decodeWebhookSecret('not base64!')).toBeNull();
  });
});
