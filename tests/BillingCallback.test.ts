import { describe, expect, it } from 'vitest';
import {
  BILLING_CALLBACK_UNKNOWN_CODE,
  buildBillingReturnUrl,
  parseBillingCallback,
  resolveCallbackErrorCode,
  stripBillingParams,
} from '@shared/billing/BillingCallback';
import { BillingCallbackKind } from '@shared/billing/BillingCallbackKind';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { PlanInterval } from '@shared/billing/PlanInterval';

const BASE = 'https://ridgeline.example.com/app/';
const CUSTOMER_KEY = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const AUTH_KEY = 'bln_AbCdEf123456';

describe('buildBillingReturnUrl', () => {
  it('origin + pathname에 billing·interval 쿼리를 붙인다', () => {
    expect(
      buildBillingReturnUrl(
        'https://ridgeline.example.com',
        '/app/',
        BillingCallbackKind.SUCCESS,
        PlanInterval.MONTH,
      ),
    ).toBe('https://ridgeline.example.com/app/?billing=success&interval=MONTH');
    expect(
      buildBillingReturnUrl(
        'https://ridgeline.example.com',
        '/',
        BillingCallbackKind.FAIL,
        PlanInterval.YEAR,
      ),
    ).toBe('https://ridgeline.example.com/?billing=fail&interval=YEAR');
  });

  it('NONE이면 던진다', () => {
    expect(() =>
      buildBillingReturnUrl(
        'https://ridgeline.example.com',
        '/',
        BillingCallbackKind.NONE,
        PlanInterval.MONTH,
      ),
    ).toThrow();
  });

  it('만든 성공 주소에 토스 쿼리가 붙으면 SUCCESS로 해석된다', () => {
    const returnUrl = buildBillingReturnUrl(
      'https://ridgeline.example.com',
      '/app/',
      BillingCallbackKind.SUCCESS,
      PlanInterval.YEAR,
    );

    expect(parseBillingCallback(`${returnUrl}&customerKey=${CUSTOMER_KEY}&authKey=${AUTH_KEY}`)).toEqual({
      kind: BillingCallbackKind.SUCCESS,
      authKey: AUTH_KEY,
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.YEAR,
    });
  });
});

describe('parseBillingCallback', () => {
  it.each([BASE, `${BASE}?subscribe=1`, `${BASE}?billing=other&authKey=x`, 'not a url', ''])(
    '결제 마커가 없으면 NONE: %s',
    (url) => {
      expect(parseBillingCallback(url)).toEqual({ kind: BillingCallbackKind.NONE });
    },
  );

  it('성공 마커와 올바른 값이면 SUCCESS', () => {
    expect(
      parseBillingCallback(
        `${BASE}?billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=${AUTH_KEY}#map`,
      ),
    ).toEqual({
      kind: BillingCallbackKind.SUCCESS,
      authKey: AUTH_KEY,
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.MONTH,
    });
  });

  it.each([
    `${BASE}?billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}`,
    `${BASE}?billing=success&interval=MONTH&authKey=${AUTH_KEY}`,
    `${BASE}?billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=`,
    `${BASE}?billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=${'a'.repeat(301)}`,
    `${BASE}?billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=a%0Ab`,
    `${BASE}?billing=success&interval=MONTH&customerKey=short&authKey=${AUTH_KEY}`,
    `${BASE}?billing=success&interval=WEEK&customerKey=${CUSTOMER_KEY}&authKey=${AUTH_KEY}`,
    `${BASE}?billing=success&customerKey=${CUSTOMER_KEY}&authKey=${AUTH_KEY}`,
  ])('성공 마커지만 값이 잘못되면 FAIL INVALID_CALLBACK: %#', (url) => {
    expect(parseBillingCallback(url)).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: BillingErrorCode.INVALID_CALLBACK,
      message: null,
    });
  });

  it('authKey 300자는 허용한다', () => {
    const authKey = 'a'.repeat(300);
    const result = parseBillingCallback(
      `${BASE}?billing=success&interval=YEAR&customerKey=${CUSTOMER_KEY}&authKey=${authKey}`,
    );

    expect(result.kind).toBe(BillingCallbackKind.SUCCESS);
  });

  it('실패 마커면 토스 code·message를 꺼낸다', () => {
    expect(
      parseBillingCallback(
        `${BASE}?billing=fail&interval=MONTH&code=PAY_PROCESS_CANCELED&message=${encodeURIComponent('사용자가 결제를 취소하였습니다')}`,
      ),
    ).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: 'PAY_PROCESS_CANCELED',
      message: '사용자가 결제를 취소하였습니다',
    });
  });

  it('실패 마커에 code가 없거나 형식이 어긋나면 기본 코드, 제어 문자가 든 message는 버린다', () => {
    expect(parseBillingCallback(`${BASE}?billing=fail`)).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: BILLING_CALLBACK_UNKNOWN_CODE,
      message: null,
    });
    expect(parseBillingCallback(`${BASE}?billing=fail&code=%3Cscript%3E&message=a%0Ab`)).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: BILLING_CALLBACK_UNKNOWN_CODE,
      message: null,
    });
  });

  it('실패 message는 200자로 자른다', () => {
    const result = parseBillingCallback(`${BASE}?billing=fail&code=X&message=${'가'.repeat(500)}`);

    expect(result.kind === BillingCallbackKind.FAIL && result.message?.length).toBe(200);
  });

  it('실패 마커는 authKey가 함께 와도 FAIL', () => {
    const result = parseBillingCallback(
      `${BASE}?billing=fail&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=${AUTH_KEY}&code=REJECT_CARD_COMPANY`,
    );

    expect(result.kind).toBe(BillingCallbackKind.FAIL);
  });
});

describe('resolveCallbackErrorCode', () => {
  it('사용자 취소는 USER_CANCELED, 우리 코드는 그대로, 그 밖은 PAYMENT_FAILED', () => {
    expect(resolveCallbackErrorCode('PAY_PROCESS_CANCELED')).toBe(BillingErrorCode.USER_CANCELED);
    expect(resolveCallbackErrorCode('USER_CANCEL')).toBe(BillingErrorCode.USER_CANCELED);
    expect(resolveCallbackErrorCode(BillingErrorCode.INVALID_CALLBACK)).toBe(
      BillingErrorCode.INVALID_CALLBACK,
    );
    expect(resolveCallbackErrorCode('PAY_PROCESS_ABORTED')).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(resolveCallbackErrorCode(BILLING_CALLBACK_UNKNOWN_CODE)).toBe(BillingErrorCode.PAYMENT_FAILED);
  });
});

describe('stripBillingParams', () => {
  it('결제 쿼리만 지우고 나머지 쿼리·해시는 남긴다', () => {
    expect(
      stripBillingParams(
        `${BASE}?subscribe=1&billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=${AUTH_KEY}&code=X&message=y&mountain=bukhan#route`,
      ),
    ).toBe(`${BASE}?subscribe=1&mountain=bukhan#route`);
  });

  it('모두 지우면 물음표도 남기지 않는다', () => {
    expect(stripBillingParams(`${BASE}?billing=fail&code=X`)).toBe(BASE);
  });

  it('지울 쿼리가 없거나 URL이 아니면 입력 그대로', () => {
    expect(stripBillingParams(`${BASE}?a=1&b=2#h`)).toBe(`${BASE}?a=1&b=2#h`);
    expect(stripBillingParams('not a url')).toBe('not a url');
  });
});
