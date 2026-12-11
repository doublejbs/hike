import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import {
  MAX_BODY_BYTES,
  parseConfirmRequest,
  parsePrepareRequest,
  readJsonBody,
  resolveCorsOrigin,
} from '../supabase/functions/_shared/BillingRequestValidator.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';

const CUSTOMER_KEY = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const INVALID = { ok: false, code: BillingErrorCode.INVALID_REQUEST };

describe('readJsonBody', () => {
  it('객체 JSON이면 값을 돌려준다', () => {
    expect(readJsonBody('{"interval":"MONTH"}')).toEqual({ ok: true, value: { interval: 'MONTH' } });
  });

  it.each(['', 'not json', '[]', '"text"', '1', 'null', '{"a":1'])('객체 JSON이 아니면 거부: %j', (text) => {
    expect(readJsonBody(text)).toEqual(INVALID);
  });

  it('4096바이트까지 받고 넘으면 거부 (UTF-8 바이트 기준)', () => {
    const fill = (length: number) => `{"a":"${'x'.repeat(length - 8)}"}`;

    expect(MAX_BODY_BYTES).toBe(4096);
    expect(readJsonBody(fill(4096)).ok).toBe(true);
    expect(readJsonBody(fill(4097))).toEqual(INVALID);
    // 한글 한 글자는 3바이트: 글자 수는 4096 이하지만 바이트는 넘는다
    expect(readJsonBody(`{"a":"${'가'.repeat(1400)}"}`)).toEqual(INVALID);
  });
});

describe('parsePrepareRequest', () => {
  it('주기만 받는다 (금액 등 다른 필드는 무시)', () => {
    expect(parsePrepareRequest({ interval: 'YEAR', amount: 1 })).toEqual({
      ok: true,
      interval: PlanInterval.YEAR,
    });
  });

  it.each([null, {}, { interval: 'year' }, { interval: 'WEEK' }, { interval: 1 }, []])('거부: %j', (body) => {
    expect(parsePrepareRequest(body)).toEqual(INVALID);
  });
});

describe('parseConfirmRequest', () => {
  const body = { billingKey: 'billing-key-fake', customerKey: CUSTOMER_KEY, interval: 'MONTH' };

  it('billingKey·customerKey·interval을 돌려준다', () => {
    expect(parseConfirmRequest(body)).toEqual({
      ok: true,
      billingKey: 'billing-key-fake',
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.MONTH,
    });
    expect(parseConfirmRequest({ ...body, billingKey: 'a'.repeat(200) }).ok).toBe(true);
  });

  it.each([
    { billingKey: '' },
    { billingKey: 'a'.repeat(201) },
    { billingKey: 'a\nb' },
    { billingKey: 12 },
    { billingKey: undefined, authKey: 'bln_auth' },
    { customerKey: 'short' },
    { customerKey: undefined },
    { interval: 'DAY' },
  ])('거부: %j', (override) => {
    expect(parseConfirmRequest({ ...body, ...override })).toEqual(INVALID);
  });

  it('객체가 아니면 거부', () => {
    expect(parseConfirmRequest('x')).toEqual(INVALID);
  });
});

describe('resolveCorsOrigin', () => {
  const allowed = 'https://ridgeline.example.com, http://localhost:5173 ,app://ridgeline';

  it('허용 목록에 정확히 있으면 그 origin', () => {
    expect(resolveCorsOrigin('https://ridgeline.example.com', allowed)).toBe('https://ridgeline.example.com');
    expect(resolveCorsOrigin('http://localhost:5173', allowed)).toBe('http://localhost:5173');
    expect(resolveCorsOrigin('app://ridgeline', allowed)).toBe('app://ridgeline');
  });

  it.each([
    null,
    '',
    'null',
    'https://ridgeline.example.com/',
    'https://RIDGELINE.example.com',
    'https://ridgeline.example.com.evil.com',
    'http://ridgeline.example.com',
    'http://localhost:5174',
  ])('그 밖은 null: %j', (origin) => {
    expect(resolveCorsOrigin(origin, allowed)).toBeNull();
  });

  it('목록이 비었거나 와일드카드·null 항목은 무시한다', () => {
    expect(resolveCorsOrigin('https://a.example.com', undefined)).toBeNull();
    expect(resolveCorsOrigin('https://a.example.com', '')).toBeNull();
    expect(resolveCorsOrigin('*', '*')).toBeNull();
    expect(resolveCorsOrigin('null', 'null')).toBeNull();
  });
});
