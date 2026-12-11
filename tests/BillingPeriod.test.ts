import { describe, expect, it } from 'vitest';
import { buildOrderId, buildOrderIdPrefix, isValidOrderId } from '../supabase/functions/_shared/BillingOrderId.ts';
import { computePeriodEnd, computePeriodStart } from '../supabase/functions/_shared/BillingPeriod.ts';
import { PlanInterval } from '../supabase/functions/_shared/PlanInterval.ts';

/** KST 벽시계 시각을 UTC Date로 */
const kst = (text: string): Date => new Date(`${text}+09:00`);

describe('computePeriodEnd', () => {
  it('cycleIndex 0은 anchor에서 1주기 뒤', () => {
    expect(computePeriodEnd(kst('2026-01-15T10:20:30.400'), PlanInterval.MONTH, 0)).toEqual(
      kst('2026-02-15T10:20:30.400'),
    );
    expect(computePeriodEnd(kst('2026-01-15T10:20:30.400'), PlanInterval.YEAR, 0)).toEqual(
      kst('2027-01-15T10:20:30.400'),
    );
  });

  it('없는 날은 말일로 당기고 매번 anchor에서 계산한다 (1/31 → 2/28 → 3/31)', () => {
    const anchor = kst('2026-01-31T09:00:00');

    expect(computePeriodEnd(anchor, PlanInterval.MONTH, 0)).toEqual(kst('2026-02-28T09:00:00'));
    expect(computePeriodEnd(anchor, PlanInterval.MONTH, 1)).toEqual(kst('2026-03-31T09:00:00'));
    expect(computePeriodEnd(anchor, PlanInterval.MONTH, 2)).toEqual(kst('2026-04-30T09:00:00'));
    expect(computePeriodEnd(anchor, PlanInterval.MONTH, 11)).toEqual(kst('2027-01-31T09:00:00'));
  });

  it('윤년 2월은 29일', () => {
    expect(computePeriodEnd(kst('2028-01-31T12:00:00'), PlanInterval.MONTH, 0)).toEqual(
      kst('2028-02-29T12:00:00'),
    );
    expect(computePeriodEnd(kst('2028-02-29T12:00:00'), PlanInterval.YEAR, 0)).toEqual(
      kst('2029-02-28T12:00:00'),
    );
    expect(computePeriodEnd(kst('2028-02-29T12:00:00'), PlanInterval.YEAR, 3)).toEqual(
      kst('2032-02-29T12:00:00'),
    );
  });

  it('UTC가 아닌 KST 달력으로 계산한다', () => {
    // UTC로는 1/31 15:30이지만 KST로는 2/1 00:30 → 3/1 00:30 (KST)
    const anchor = new Date('2026-01-31T15:30:00Z');

    expect(computePeriodEnd(anchor, PlanInterval.MONTH, 0)).toEqual(kst('2026-03-01T00:30:00'));
    // KST 1/31 23:59 (UTC 14:59) → KST 2/28 23:59
    expect(computePeriodEnd(new Date('2026-01-31T14:59:00Z'), PlanInterval.MONTH, 0)).toEqual(
      kst('2026-02-28T23:59:00'),
    );
  });

  it('잘못된 입력은 던진다', () => {
    const anchor = kst('2026-01-01T00:00:00');

    expect(() => computePeriodEnd(anchor, PlanInterval.MONTH, -1)).toThrow(RangeError);
    expect(() => computePeriodEnd(anchor, PlanInterval.MONTH, 1.5)).toThrow(RangeError);
    expect(() => computePeriodEnd(new Date(Number.NaN), PlanInterval.MONTH, 0)).toThrow(RangeError);
  });
});

describe('computePeriodStart', () => {
  it('cycleIndex 0은 anchor, n은 n-1번째 주기의 끝', () => {
    const anchor = kst('2026-01-31T09:00:00');

    expect(computePeriodStart(anchor, PlanInterval.MONTH, 0)).toEqual(anchor);

    for (let cycle = 1; cycle < 30; cycle += 1) {
      expect(computePeriodStart(anchor, PlanInterval.MONTH, cycle)).toEqual(
        computePeriodEnd(anchor, PlanInterval.MONTH, cycle - 1),
      );
    }
  });
});

describe('buildOrderId', () => {
  const userId = '7D1F6C1E-0D1F-4A35-9A51-6A3A3C2B9F10';

  it('rl<uuid base36 25자><KST yyyymmdd><시도> (36자, 소문자·숫자만 — 결제사 공통 40자·영숫자 제한 안)', () => {
    const orderId = buildOrderId(userId, new Date('2026-01-31T15:30:00Z'), 2);

    expect(orderId).toBe('rl7eo7jtdvi8m053ppqo9ht5iq8202602012');
    expect(orderId).toHaveLength(36);
    expect(orderId).toMatch(/^[a-z0-9]{1,40}$/);
    expect(isValidOrderId(orderId)).toBe(true);
  });

  it('대소문자가 다른 같은 uuid는 같은 주문번호, 가장 큰 uuid도 25자 안', () => {
    const date = new Date('2026-12-03T01:00:00Z');

    expect(buildOrderId(userId.toLowerCase(), date, 0)).toBe(buildOrderId(userId, date, 0));
    expect(buildOrderId('ffffffff-ffff-ffff-ffff-ffffffffffff', date, 9)).toBe('rlf5lxx1zz5pnorynqglhzmsp33202612039');
    expect(buildOrderId('00000000-0000-0000-0000-000000000001', date, 0)).toBe(`rl${'0'.repeat(24)}1202612030`);
  });

  it('앞부분은 길이가 늘 같아 다른 사용자·다른 날의 앞부분으로 시작하지 않는다 (선점 RPC의 starts_with 세기)', () => {
    const date = new Date('2026-12-03T01:00:00Z');
    const prefix = buildOrderIdPrefix(userId, date);
    const others = [
      buildOrderId('00000000-0000-0000-0000-000000000001', date, 0),
      buildOrderId(userId, new Date('2026-12-04T01:00:00Z'), 0),
    ];

    expect(prefix).toHaveLength(35);
    expect(buildOrderId(userId, date, 3).startsWith(prefix)).toBe(true);
    expect(others.some((orderId) => orderId.startsWith(prefix))).toBe(false);
  });

  it.each(['', 'not-a-uuid', '7d1f6c1e0d1f4a359a516a3a3c2b9f10', '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f1g'])(
    '잘못된 uuid는 던진다: %s',
    (value) => {
      expect(() => buildOrderId(value, new Date(), 0)).toThrow();
    },
  );

  it.each([-1, 10, 1.5, Number.NaN])('attempt가 0–9 정수가 아니면 던진다: %s', (attempt) => {
    expect(() => buildOrderId(userId, new Date(), attempt)).toThrow();
  });

  it('잘못된 날짜는 던진다', () => {
    expect(() => buildOrderId(userId, new Date(Number.NaN), 0)).toThrow();
  });
});

describe('isValidOrderId', () => {
  it.each(['abcdef', 'a'.repeat(64), 'A-b_C=9'])('허용: %s', (value) => {
    expect(isValidOrderId(value)).toBe(true);
  });

  it.each(['abcde', 'a'.repeat(65), 'abc def', 'abc/def', 'abc.def', '주문번호abc'])('거부: %s', (value) => {
    expect(isValidOrderId(value)).toBe(false);
  });
});
