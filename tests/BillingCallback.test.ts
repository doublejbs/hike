import { describe, expect, it } from 'vitest';
import {
  BILLING_CALLBACK_UNKNOWN_CODE,
  appendBillingKey,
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
const BILLING_KEY = 'billing-key-0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const RETURN_QUERY = `billing=return&interval=MONTH&customerKey=${CUSTOMER_KEY}`;

describe('buildBillingReturnUrl', () => {
  it('origin + pathname에 billing=return·interval·customerKey 쿼리를 붙인다 (기존 쿼리·해시는 버린다)', () => {
    expect(buildBillingReturnUrl('https://ridgeline.example.com', '/app/', PlanInterval.MONTH, CUSTOMER_KEY)).toBe(
      `https://ridgeline.example.com/app/?billing=return&interval=MONTH&customerKey=${CUSTOMER_KEY}`,
    );
    expect(buildBillingReturnUrl('https://ridgeline.example.com', '/', PlanInterval.YEAR, CUSTOMER_KEY)).toBe(
      `https://ridgeline.example.com/?billing=return&interval=YEAR&customerKey=${CUSTOMER_KEY}`,
    );
  });

  it('만든 복귀 주소에 포트원이 billingKey를 붙이면 SUCCESS로 해석된다', () => {
    const returnUrl = buildBillingReturnUrl('https://ridgeline.example.com', '/app/', PlanInterval.YEAR, CUSTOMER_KEY);

    expect(parseBillingCallback(appendBillingKey(returnUrl, BILLING_KEY))).toEqual({
      kind: BillingCallbackKind.SUCCESS,
      billingKey: BILLING_KEY,
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.YEAR,
    });
  });
});

describe('parseBillingCallback', () => {
  it.each([
    BASE,
    `${BASE}?subscribe=1`,
    `${BASE}?billing=other&billingKey=x`,
    // 이전 결제사의 복귀 표지는 더 이상 해석하지 않는다
    `${BASE}?billing=success&interval=MONTH&customerKey=${CUSTOMER_KEY}&authKey=x`,
    `${BASE}?billing=fail&code=X`,
    'not a url',
    '',
  ])('결제 표지(billing=return)가 없으면 NONE: %s', (url) => {
    expect(parseBillingCallback(url)).toEqual({ kind: BillingCallbackKind.NONE });
  });

  it('billing=return과 올바른 billingKey·customerKey·interval이면 SUCCESS', () => {
    expect(parseBillingCallback(`${BASE}?${RETURN_QUERY}&billingKey=${BILLING_KEY}#map`)).toEqual({
      kind: BillingCallbackKind.SUCCESS,
      billingKey: BILLING_KEY,
      customerKey: CUSTOMER_KEY,
      interval: PlanInterval.MONTH,
    });
  });

  it.each([
    `${BASE}?${RETURN_QUERY}`,
    `${BASE}?billing=return&interval=MONTH&billingKey=${BILLING_KEY}`,
    `${BASE}?${RETURN_QUERY}&billingKey=`,
    `${BASE}?${RETURN_QUERY}&billingKey=${'a'.repeat(201)}`,
    `${BASE}?${RETURN_QUERY}&billingKey=a%0Ab`,
    `${BASE}?billing=return&interval=MONTH&customerKey=short&billingKey=${BILLING_KEY}`,
    `${BASE}?billing=return&interval=WEEK&customerKey=${CUSTOMER_KEY}&billingKey=${BILLING_KEY}`,
    `${BASE}?billing=return&customerKey=${CUSTOMER_KEY}&billingKey=${BILLING_KEY}`,
  ])('billing=return인데 code가 없고 값이 잘못되면 FAIL INVALID_CALLBACK: %#', (url) => {
    expect(parseBillingCallback(url)).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: BillingErrorCode.INVALID_CALLBACK,
      message: null,
    });
  });

  it('billingKey 200자는 허용한다', () => {
    const result = parseBillingCallback(`${BASE}?${RETURN_QUERY}&billingKey=${'a'.repeat(200)}`);

    expect(result.kind).toBe(BillingCallbackKind.SUCCESS);
  });

  it('code가 있으면 포트원 code·message를 꺼낸 FAIL', () => {
    expect(
      parseBillingCallback(
        `${BASE}?${RETURN_QUERY}&code=FAILURE_TYPE_PG&message=${encodeURIComponent('[PG] 카드 정보가 올바르지 않습니다')}&pgCode=8326&pgMessage=x`,
      ),
    ).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: 'FAILURE_TYPE_PG',
      message: '[PG] 카드 정보가 올바르지 않습니다',
    });
  });

  it('SDK가 실패에도 billingKey를 붙이므로 code가 있으면 billingKey가 있어도 FAIL', () => {
    const result = parseBillingCallback(`${BASE}?${RETURN_QUERY}&billingKey=${BILLING_KEY}&code=PG_PROVIDER_ERROR`);

    expect(result).toEqual({ kind: BillingCallbackKind.FAIL, code: 'PG_PROVIDER_ERROR', message: null });
  });

  it('code 형식이 어긋나면 기본 코드, 제어 문자가 든 message는 버린다', () => {
    expect(parseBillingCallback(`${BASE}?billing=return&code=`)).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: BILLING_CALLBACK_UNKNOWN_CODE,
      message: null,
    });
    expect(parseBillingCallback(`${BASE}?billing=return&code=%3Cscript%3E&message=a%0Ab`)).toEqual({
      kind: BillingCallbackKind.FAIL,
      code: BILLING_CALLBACK_UNKNOWN_CODE,
      message: null,
    });
  });

  it('실패 message는 200자로 자른다', () => {
    const result = parseBillingCallback(`${BASE}?billing=return&code=X&message=${'가'.repeat(500)}`);

    expect(result.kind === BillingCallbackKind.FAIL && result.message?.length).toBe(200);
  });
});

describe('resolveCallbackErrorCode', () => {
  it('알려진 사용자 취소 코드가 없으므로 결제사 코드는 PAYMENT_FAILED, 우리 코드는 그대로', () => {
    expect(resolveCallbackErrorCode('FAILURE_TYPE_PG')).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(resolveCallbackErrorCode('PG_PROVIDER_ERROR')).toBe(BillingErrorCode.PAYMENT_FAILED);
    // 이전 결제사의 취소 코드는 더 이상 취소로 보지 않는다
    expect(resolveCallbackErrorCode('PAY_PROCESS_CANCELED')).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(resolveCallbackErrorCode(BillingErrorCode.INVALID_CALLBACK)).toBe(BillingErrorCode.INVALID_CALLBACK);
    expect(resolveCallbackErrorCode(BILLING_CALLBACK_UNKNOWN_CODE)).toBe(BillingErrorCode.PAYMENT_FAILED);
  });
});

describe('stripBillingParams', () => {
  it('결제 쿼리(포트원 pgCode·pgMessage·billingIssueToken·paymentId 포함)만 지우고 나머지 쿼리·해시는 남긴다', () => {
    expect(
      stripBillingParams(
        `${BASE}?subscribe=1&${RETURN_QUERY}&billingKey=${BILLING_KEY}&code=X&message=y&pgCode=1&pgMessage=z&billingIssueToken=t&paymentId=p&mountain=bukhan#route`,
      ),
    ).toBe(`${BASE}?subscribe=1&mountain=bukhan#route`);
  });

  it('모두 지우면 물음표도 남기지 않는다', () => {
    expect(stripBillingParams(`${BASE}?billing=return&code=X`)).toBe(BASE);
  });

  it('지울 쿼리가 없거나 URL이 아니면 입력 그대로', () => {
    expect(stripBillingParams(`${BASE}?a=1&b=2#h`)).toBe(`${BASE}?a=1&b=2#h`);
    expect(stripBillingParams('not a url')).toBe('not a url');
  });
});
