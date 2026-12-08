import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import {
  DEFAULT_TOSS_BASE_URL,
  DEFAULT_TOSS_TIMEOUT_MS,
  TOSS_AMOUNT_MISMATCH_CODE,
  TOSS_INVALID_RESPONSE_CODE,
  TOSS_NETWORK_CODE,
  TOSS_NOT_CONFIGURED_CODE,
  createTossApiClient,
  isOutcomeUnknown,
  mapTossErrorCode,
} from '../supabase/functions/_shared/TossApiClient.ts';
import type { FetchFn } from '../supabase/functions/_shared/TossApiClient.ts';

const SECRET_KEY = 'test_sk_FAKEFAKEFAKE1234567890';
const BILLING_KEY = 'fake/billing+key=';
const CUSTOMER_KEY = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const ORDER_ID = 'rl_7d1f6c1e0d1f4a359a516a3a3c2b9f10_20260201_0';

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const createFakeFetch = (respond: (call: RecordedCall) => Response | Promise<Response>) => {
  const calls: RecordedCall[] = [];
  const fetchFn: FetchFn = async (input, init) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const call: RecordedCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };

    calls.push(call);

    return respond(call);
  };

  return { calls, fetchFn };
};

const PAYMENT = {
  mId: 'tvivarepublica',
  paymentKey: 'fake_payment_key',
  orderId: ORDER_ID,
  status: 'DONE',
  approvedAt: '2026-02-01T00:00:01+09:00',
  totalAmount: 4900,
  receipt: { url: 'https://dashboard.tosspayments.com/receipt/fake' },
  card: { issuerCode: '61', number: '43301234****123*', approveNo: '000000' },
  secret: 'should-not-leak',
};

const chargeRequest = {
  billingKey: BILLING_KEY,
  customerKey: CUSTOMER_KEY,
  amount: 4900,
  orderId: ORDER_ID,
  orderName: 'Trail Studio Plus 월 구독',
};

describe('createTossApiClient 공통', () => {
  it('Basic 인증·JSON 헤더를 보내고 기본 주소·제한 시간을 쓴다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, { billingKey: 'bk', card: {} }));
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn });

    await client.issueBillingKey({ authKey: 'auth', customerKey: CUSTOMER_KEY });

    expect(DEFAULT_TOSS_BASE_URL).toBe('https://api.tosspayments.com');
    expect(DEFAULT_TOSS_TIMEOUT_MS).toBe(60000);
    expect(calls[0]?.url).toBe('https://api.tosspayments.com/v1/billing/authorizations/issue');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers.authorization).toBe(`Basic ${btoa(`${SECRET_KEY}:`)}`);
    expect(calls[0]?.headers['content-type']).toBe('application/json');
    expect(calls[0]?.body).toEqual({ authKey: 'auth', customerKey: CUSTOMER_KEY });
  });

  it('시크릿 키가 비면 호출하지 않고 NOT_CONFIGURED', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, {}));
    const client = createTossApiClient({ secretKey: '', fetchFn });

    expect(await client.deleteBillingKey(BILLING_KEY)).toEqual({
      ok: false,
      code: TOSS_NOT_CONFIGURED_CODE,
      httpStatus: null,
    });
    expect(calls).toHaveLength(0);
  });

  it('baseUrl 끝 슬래시를 정리한다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, undefined));
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn, baseUrl: 'https://toss.test/' });

    await client.deleteBillingKey('bk');
    expect(calls[0]?.url).toBe('https://toss.test/v1/billing/bk');
  });

  it('fetch가 던지면 NETWORK (결과 불명)', async () => {
    const client = createTossApiClient({
      secretKey: SECRET_KEY,
      fetchFn: () => Promise.reject(new TypeError('fetch failed')),
    });
    const result = await client.chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: TOSS_NETWORK_CODE, httpStatus: null });
    expect(isOutcomeUnknown(result)).toBe(true);
  });

  it('제한 시간이 지나면 요청을 취소하고 NETWORK', async () => {
    let aborted = false;
    const fetchFn: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn, timeoutMs: 10 });

    expect(await client.chargeBilling(chargeRequest)).toEqual({
      ok: false,
      code: TOSS_NETWORK_CODE,
      httpStatus: null,
    });
    expect(aborted).toBe(true);
  });

  it('오류 본문에서 code만 꺼낸다 (message는 버린다)', async () => {
    const { fetchFn } = createFakeFetch(() =>
      jsonResponse(400, { code: 'REJECT_CARD_COMPANY', message: `거절 ${SECRET_KEY} ${BILLING_KEY}` }),
    );
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn });
    const result = await client.chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: 'REJECT_CARD_COMPANY', httpStatus: 400 });
    expect(JSON.stringify(result)).not.toContain(SECRET_KEY);
    expect(JSON.stringify(result)).not.toContain(BILLING_KEY);
    expect(isOutcomeUnknown(result)).toBe(false);
  });

  it('오류 본문이 JSON이 아니거나 code 형식이 어긋나면 UNKNOWN_ERROR', async () => {
    const htmlFetch: FetchFn = async () => new Response('<html>bad gateway</html>', { status: 502 });
    const weirdFetch: FetchFn = async () => jsonResponse(400, { code: 'has space <x>' });

    expect(
      await createTossApiClient({ secretKey: SECRET_KEY, fetchFn: htmlFetch }).deleteBillingKey('bk'),
    ).toEqual({
      ok: false,
      code: 'UNKNOWN_ERROR',
      httpStatus: 502,
    });
    expect(
      await createTossApiClient({ secretKey: SECRET_KEY, fetchFn: weirdFetch }).deleteBillingKey('bk'),
    ).toEqual({
      ok: false,
      code: 'UNKNOWN_ERROR',
      httpStatus: 400,
    });
  });

  it('5xx는 결과 불명으로 본다', () => {
    expect(isOutcomeUnknown({ ok: false, code: 'FAILED_INTERNAL_SYSTEM_PROCESSING', httpStatus: 500 })).toBe(
      true,
    );
    expect(isOutcomeUnknown({ ok: false, code: TOSS_INVALID_RESPONSE_CODE, httpStatus: 200 })).toBe(true);
    expect(isOutcomeUnknown({ ok: true })).toBe(false);
  });
});

describe('issueBillingKey', () => {
  it('빌링키와 카드 정보만 꺼낸다', async () => {
    const { fetchFn } = createFakeFetch(() =>
      jsonResponse(200, {
        mId: 'tvivarepublica',
        customerKey: CUSTOMER_KEY,
        billingKey: 'issued_billing_key',
        cardCompany: '현대',
        cardNumber: '43301234****123*',
        card: { issuerCode: '61', acquirerCode: '61', number: '43301234****123*', cardType: '신용' },
      }),
    );
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn });

    expect(await client.issueBillingKey({ authKey: 'auth', customerKey: CUSTOMER_KEY })).toEqual({
      ok: true,
      billing: {
        billingKey: 'issued_billing_key',
        cardIssuerCode: '61',
        cardNumberMasked: '43301234****123*',
      },
    });
  });

  it('카드 정보가 없으면 null, 빌링키가 없으면 INVALID_RESPONSE', async () => {
    const noCard = createFakeFetch(() => jsonResponse(200, { billingKey: 'bk' }));
    const noKey = createFakeFetch(() => jsonResponse(200, { card: {} }));

    expect(
      await createTossApiClient({ secretKey: SECRET_KEY, fetchFn: noCard.fetchFn }).issueBillingKey({
        authKey: 'a',
        customerKey: CUSTOMER_KEY,
      }),
    ).toEqual({ ok: true, billing: { billingKey: 'bk', cardIssuerCode: null, cardNumberMasked: null } });
    expect(
      await createTossApiClient({ secretKey: SECRET_KEY, fetchFn: noKey.fetchFn }).issueBillingKey({
        authKey: 'a',
        customerKey: CUSTOMER_KEY,
      }),
    ).toEqual({ ok: false, code: TOSS_INVALID_RESPONSE_CODE, httpStatus: 200 });
  });

  it('잘못된 입력은 호출하지 않고 INVALID_REQUEST', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, {}));
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn });

    expect((await client.issueBillingKey({ authKey: '', customerKey: CUSTOMER_KEY })).ok).toBe(false);
    expect((await client.issueBillingKey({ authKey: 'a', customerKey: 'short' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('chargeBilling', () => {
  it('경로에 인코딩한 빌링키를 넣고 결제 필드만 검증해 꺼낸다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, PAYMENT));
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn });
    const result = await client.chargeBilling({ ...chargeRequest, customerEmail: 'hiker@example.com' });

    expect(calls[0]?.url).toBe(`https://api.tosspayments.com/v1/billing/${encodeURIComponent(BILLING_KEY)}`);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toEqual({
      customerKey: CUSTOMER_KEY,
      amount: 4900,
      orderId: ORDER_ID,
      orderName: 'Trail Studio Plus 월 구독',
      customerEmail: 'hiker@example.com',
    });
    expect(result).toEqual({
      ok: true,
      payment: {
        paymentKey: 'fake_payment_key',
        status: 'DONE',
        approvedAt: '2026-02-01T00:00:01+09:00',
        totalAmount: 4900,
        receiptUrl: 'https://dashboard.tosspayments.com/receipt/fake',
        cardIssuerCode: '61',
        cardNumberMasked: '43301234****123*',
      },
    });
  });

  it('customerEmail이 없으면 본문에 넣지 않는다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, PAYMENT));

    await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).chargeBilling(chargeRequest);
    expect(calls[0]?.body).not.toHaveProperty('customerEmail');
  });

  it('DONE이 아니거나 금액이 다르면 성공이 아니다', async () => {
    const notDone = createFakeFetch(() => jsonResponse(200, { ...PAYMENT, status: 'ABORTED' }));
    const wrongAmount = createFakeFetch(() => jsonResponse(200, { ...PAYMENT, totalAmount: 100 }));

    const notDoneResult = await createTossApiClient({
      secretKey: SECRET_KEY,
      fetchFn: notDone.fetchFn,
    }).chargeBilling(chargeRequest);
    const wrongAmountResult = await createTossApiClient({
      secretKey: SECRET_KEY,
      fetchFn: wrongAmount.fetchFn,
    }).chargeBilling(chargeRequest);

    expect(notDoneResult.ok).toBe(false);
    expect(wrongAmountResult.ok).toBe(false);
  });

  it('금액이 다른 승인은 AMOUNT_MISMATCH와 함께 승인된 결제(paymentKey)를 돌려준다', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...PAYMENT, totalAmount: 100 }));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).chargeBilling(chargeRequest);

    expect(result).toMatchObject({
      ok: false,
      code: TOSS_AMOUNT_MISMATCH_CODE,
      httpStatus: null,
      approvedPayment: { paymentKey: 'fake_payment_key', totalAmount: 100, status: 'DONE' },
    });
    expect(JSON.stringify(result)).not.toContain('should-not-leak');
  });

  it('멱등키를 Idempotency-Key 헤더로 보낸다 (발급·청구)', async () => {
    const { calls, fetchFn } = createFakeFetch((call) =>
      call.url.endsWith('/issue') ? jsonResponse(200, { billingKey: 'bk', card: {} }) : jsonResponse(200, PAYMENT),
    );
    const client = createTossApiClient({ secretKey: SECRET_KEY, fetchFn });

    await client.issueBillingKey({ authKey: 'auth', customerKey: CUSTOMER_KEY, idempotencyKey: `issue-${ORDER_ID}` });
    await client.chargeBilling({ ...chargeRequest, idempotencyKey: `charge-${ORDER_ID}` });
    await client.chargeBilling(chargeRequest);

    expect(calls.map((call) => call.headers['idempotency-key'])).toEqual([
      `issue-${ORDER_ID}`,
      `charge-${ORDER_ID}`,
      undefined,
    ]);
    // 본문에는 넣지 않는다
    expect(calls[1]?.body).not.toHaveProperty('idempotencyKey');
  });

  it.each(['', 'x'.repeat(301)])('잘못된 멱등키는 호출하지 않는다: 길이 %#', async (idempotencyKey) => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, PAYMENT));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).chargeBilling({
      ...chargeRequest,
      idempotencyKey,
    });

    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('같은 멱등키의 첫 요청이 처리 중(409 IDEMPOTENT_REQUEST_PROCESSING)이면 결과 불명', async () => {
    const { fetchFn } = createFakeFetch(() =>
      jsonResponse(409, { code: 'IDEMPOTENT_REQUEST_PROCESSING', message: 'processing' }),
    );
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).chargeBilling({
      ...chargeRequest,
      idempotencyKey: `charge-${ORDER_ID}`,
    });

    expect(result).toEqual({ ok: false, code: 'IDEMPOTENT_REQUEST_PROCESSING', httpStatus: 409 });
    expect(isOutcomeUnknown(result)).toBe(true);
  });

  it('2xx인데 본문을 해석할 수 없으면 INVALID_RESPONSE (결과 불명)', async () => {
    const { fetchFn } = createFakeFetch(() => new Response('not json', { status: 200 }));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: TOSS_INVALID_RESPONSE_CODE, httpStatus: 200 });
    expect(isOutcomeUnknown(result)).toBe(true);
  });

  it.each([
    { amount: 0 },
    { amount: 4900.5 },
    { orderId: 'bad id' },
    { orderName: '' },
    { billingKey: '' },
    { customerKey: 'short' },
  ])('잘못된 요청은 호출하지 않는다: %j', async (override) => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, PAYMENT));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).chargeBilling({
      ...chargeRequest,
      ...override,
    });

    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('deleteBillingKey', () => {
  it('DELETE, 200 빈 본문이면 성공', async () => {
    const { calls, fetchFn } = createFakeFetch(() => new Response(null, { status: 200 }));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).deleteBillingKey(
      BILLING_KEY,
    );

    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url).toBe(`https://api.tosspayments.com/v1/billing/${encodeURIComponent(BILLING_KEY)}`);
    expect(result).toEqual({ ok: true });
  });
});

describe('findPaymentByOrderId', () => {
  it('GET으로 조회해 결제를 꺼낸다 (DONE이 아니어도 그대로)', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, { ...PAYMENT, status: 'ABORTED' }));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).findPaymentByOrderId(
      ORDER_ID,
    );

    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toBe(`https://api.tosspayments.com/v1/payments/orders/${ORDER_ID}`);
    expect(result.ok && result.payment?.status).toBe('ABORTED');
  });

  it('404면 payment null', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(404, { code: 'NOT_FOUND_PAYMENT', message: 'x' }));

    expect(
      await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).findPaymentByOrderId(ORDER_ID),
    ).toEqual({
      ok: true,
      payment: null,
    });
  });

  it('잘못된 orderId는 호출하지 않는다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, PAYMENT));
    const result = await createTossApiClient({ secretKey: SECRET_KEY, fetchFn }).findPaymentByOrderId('../x');

    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('mapTossErrorCode', () => {
  it.each([
    ['REJECT_CARD_COMPANY', BillingErrorCode.CARD_REJECTED],
    ['REJECT_CARD_PAYMENT', BillingErrorCode.CARD_REJECTED],
    ['INVALID_CARD_EXPIRATION', BillingErrorCode.CARD_REJECTED],
    ['INVALID_STOPPED_CARD', BillingErrorCode.CARD_REJECTED],
    ['EXCEED_MAX_DAILY_PAYMENT_COUNT', BillingErrorCode.CARD_REJECTED],
    ['NOT_MATCHES_CUSTOMER_KEY', BillingErrorCode.CUSTOMER_KEY_MISMATCH],
    ['PAY_PROCESS_CANCELED', BillingErrorCode.USER_CANCELED],
    ['FAILED_INTERNAL_SYSTEM_PROCESSING', BillingErrorCode.PAYMENT_FAILED],
    [TOSS_NETWORK_CODE, BillingErrorCode.PAYMENT_FAILED],
    ['UNKNOWN_ERROR', BillingErrorCode.PAYMENT_FAILED],
  ])('%s → %s', (code, expected) => {
    expect(mapTossErrorCode(code)).toBe(expected);
  });
});
