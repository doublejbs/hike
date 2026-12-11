import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import {
  BILLING_KEY_MISMATCH_CODE,
  BILLING_KEY_MISSING_CODE,
  DEFAULT_PORTONE_BASE_URL,
  DEFAULT_PORTONE_LOOKUP_TIMEOUT_MS,
  DEFAULT_PORTONE_TIMEOUT_MS,
  PAYMENT_AMOUNT_MISMATCH_CODE,
  PAYMENT_BILLING_KEY_MISMATCH_CODE,
  PAYMENT_INVALID_RESPONSE_CODE,
  PAYMENT_LOOKUP_FAILED_CODE,
  PAYMENT_NETWORK_CODE,
  PAYMENT_NOT_CONFIGURED_CODE,
  PAYMENT_NOT_PAID_CODE,
  PAYMENT_NOT_SETTLED_CODE,
  PAYMENT_TEST_CHANNEL_CODE,
  PAYMENT_UNRECOGNIZED_ERROR_CODE,
  PG_REJECTED_CODE,
  createPortOneApiClient,
  isNeedsReview,
  isOutcomeUnknown,
  isProviderConfigError,
  mapPaymentErrorCode,
} from '../supabase/functions/_shared/PortOneApiClient.ts';
import type { ChargeBillingResult, FetchFn } from '../supabase/functions/_shared/PortOneApiClient.ts';
import { ProviderPaymentStatus } from '../supabase/functions/_shared/ProviderPaymentStatus.ts';
import { ReviewReason } from '../supabase/functions/_shared/ReviewReason.ts';

const API_SECRET = 'fake-portone-api-secret-0123456789';
const STORE_ID = 'store-11111111-2222-3333-4444-555555555555';
const BILLING_KEY = 'billing-key-0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const CUSTOMER_KEY = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const ORDER_ID = 'rl0000000000000000000000001202602010';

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

/** 요청마다 응답을 고른다 (경로·메서드로 구분). isSeparate에 맞는 요청은 calls 대신 separated에 담는다 */
const createFakeFetch = (
  respond: (call: RecordedCall) => Response | Promise<Response>,
  isSeparate: (call: RecordedCall) => boolean = () => false,
) => {
  const calls: RecordedCall[] = [];
  const separated: RecordedCall[] = [];
  const fetchFn: FetchFn = async (input, init) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const call: RecordedCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };

    (isSeparate(call) ? separated : calls).push(call);

    return respond(call);
  };

  return { calls, separated, fetchFn };
};

const createClient = (fetchFn: FetchFn, allowTestChannel?: boolean) =>
  createPortOneApiClient({ apiSecret: API_SECRET, storeId: STORE_ID, fetchFn, allowTestChannel });

const LIVE_CHANNEL = { type: 'LIVE', id: 'channel-id-live', key: 'channel-key-live', pgProvider: 'NICEPAY_V2', pgMerchantId: 'fake' };
const TEST_CHANNEL = { ...LIVE_CHANNEL, type: 'TEST', id: 'channel-id-test', key: 'channel-key-test' };

const PAID_PAYMENT = {
  status: 'PAID',
  id: ORDER_ID,
  transactionId: '0190a1b2-0000-7000-8000-000000000001',
  storeId: STORE_ID,
  amount: { total: 4900, taxFree: 0, discount: 0, paid: 4900, cancelled: 0, cancelledTaxFree: 0 },
  paidAt: '2026-02-01T00:00:01Z',
  receiptUrl: 'https://receipt.example.test/fake',
  method: { type: 'PaymentMethodCard', card: { issuer: 'SHINHAN_CARD', number: '43301234****123*' } },
  channel: LIVE_CHANNEL,
  billingKey: BILLING_KEY,
  pgResponse: 'should-not-leak',
};

const ISSUED_BILLING_KEY = {
  status: 'ISSUED',
  billingKey: BILLING_KEY,
  storeId: STORE_ID,
  merchantId: 'merchant-fake',
  customer: { id: CUSTOMER_KEY },
  methods: [{ type: 'BillingKeyPaymentMethodCard', card: { issuer: 'KOOKMIN_CARD', number: '1234-****-****-5678' } }],
  channels: [LIVE_CHANNEL],
  issuedAt: '2026-02-01T00:00:00Z',
};

const chargeRequest = {
  billingKey: BILLING_KEY,
  customerKey: CUSTOMER_KEY,
  amount: 4900,
  orderId: ORDER_ID,
  orderName: 'Trail Studio Plus 월 구독',
};

const PAY_URL = `https://api.portone.io/payments/${ORDER_ID}/billing-key`;
const GET_PAYMENT_URL = `https://api.portone.io/payments/${ORDER_ID}?storeId=${STORE_ID}`;

/** 빌링키 발급 때 결제창에 입력된 구매자 정보 */
const ISSUED_CUSTOMER = { id: CUSTOMER_KEY, name: '김등산', phoneNumber: '01012345678', email: 'issued@example.com' };

/** 청구 전 구매자 정보 조회 (GET /billing-keys/…) */
const isCustomerLookup = (call: RecordedCall): boolean => call.method === 'GET' && call.url.includes('/billing-keys/');

/**
 * 청구 POST에는 chargeResponse, 결제 조회 GET에는 paymentResponse, 구매자 정보 조회에는 lookupResponse.
 * 구매자 정보 조회는 calls가 아니라 lookups에 담는다.
 */
const createChargeFetch = (
  chargeResponse: () => Response,
  paymentResponse: () => Response,
  lookupResponse: () => Response = () => jsonResponse(200, { ...ISSUED_BILLING_KEY, customer: ISSUED_CUSTOMER }),
) => {
  const fake = createFakeFetch((call) => {
    if (isCustomerLookup(call)) {
      return lookupResponse();
    }

    return call.method === 'POST' ? chargeResponse() : paymentResponse();
  }, isCustomerLookup);

  return { calls: fake.calls, lookups: fake.separated, fetchFn: fake.fetchFn };
};

const PAY_SUCCESS = () => jsonResponse(200, { payment: { pgTxId: 'pg-tx', paidAt: '2026-02-01T00:00:01Z' } });

describe('createPortOneApiClient 공통', () => {
  it('PortOne 인증·JSON 헤더를 보내고 기본 주소·제한 시간을 쓴다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, ISSUED_BILLING_KEY));

    await createClient(fetchFn).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY });

    expect(DEFAULT_PORTONE_BASE_URL).toBe('https://api.portone.io');
    expect(DEFAULT_PORTONE_TIMEOUT_MS).toBe(60000);
    expect(DEFAULT_PORTONE_LOOKUP_TIMEOUT_MS).toBe(15000);
    expect(calls[0]?.url).toBe(`https://api.portone.io/billing-keys/${BILLING_KEY}?storeId=${STORE_ID}`);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.headers.authorization).toBe(`PortOne ${API_SECRET}`);
    expect(calls[0]?.headers['content-type']).toBe('application/json');
    expect(calls[0]?.body).toBeUndefined();
  });

  it('API Secret이나 Store ID가 비면 호출하지 않고 NOT_CONFIGURED', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, {}));
    const expected = { ok: false, code: PAYMENT_NOT_CONFIGURED_CODE, httpStatus: null };

    expect(await createPortOneApiClient({ apiSecret: '', storeId: STORE_ID, fetchFn }).deleteBillingKey(BILLING_KEY)).toEqual(
      expected,
    );
    expect(await createPortOneApiClient({ apiSecret: API_SECRET, storeId: '', fetchFn }).chargeBilling(chargeRequest)).toEqual(
      expected,
    );
    expect(calls).toHaveLength(0);
  });

  it('baseUrl 끝 슬래시를 정리하고 경로 값을 인코딩한다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, { deletedAt: '2026-02-01T00:00:00Z' }));
    const client = createPortOneApiClient({ apiSecret: API_SECRET, storeId: STORE_ID, fetchFn, baseUrl: 'https://portone.test/' });

    await client.deleteBillingKey('a/b+c');
    expect(calls[0]?.url.startsWith('https://portone.test/billing-keys/a%2Fb%2Bc?storeId=')).toBe(true);
  });

  it('fetch가 던지면 NETWORK (결과 불명)', async () => {
    const client = createClient(() => Promise.reject(new TypeError('fetch failed')));
    const result = await client.chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_NETWORK_CODE, httpStatus: null });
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
    const client = createPortOneApiClient({ apiSecret: API_SECRET, storeId: STORE_ID, fetchFn, timeoutMs: 10, lookupTimeoutMs: 10 });

    expect(await client.chargeBilling(chargeRequest)).toEqual({ ok: false, code: PAYMENT_NETWORK_CODE, httpStatus: null });
    expect(aborted).toBe(true);
  });

  it('오류 본문에서 type만 꺼낸다 (message·pgMessage는 버린다)', async () => {
    const { fetchFn } = createFakeFetch(() =>
      jsonResponse(400, { type: 'INVALID_REQUEST', message: '고객 이메일 a@b.c 가 잘못됨' }),
    );
    const result = await createClient(fetchFn).deleteBillingKey(BILLING_KEY);

    expect(result).toEqual({ ok: false, code: 'INVALID_REQUEST', httpStatus: 400 });
    expect(JSON.stringify(result)).not.toContain('a@b.c');
  });

  it('형식에 맞지 않는 type은 UNKNOWN_ERROR', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(400, { type: 'bad type<script>' }));

    expect(await createClient(fetchFn).deleteBillingKey(BILLING_KEY)).toEqual({
      ok: false,
      code: 'UNKNOWN_ERROR',
      httpStatus: 400,
    });
  });
});

describe('verifyBillingKey', () => {
  it('발급 상태·같은 상점·같은 고객이면 빌링키와 카드 정보를 돌려준다', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, ISSUED_BILLING_KEY));

    expect(await createClient(fetchFn).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY })).toEqual({
      ok: true,
      billing: { billingKey: BILLING_KEY, cardIssuerCode: 'KOOKMIN_CARD', cardNumberMasked: '1234-****-****-5678' },
    });
  });

  it('카드 항목이 없으면 카드 정보는 null', async () => {
    const { fetchFn } = createFakeFetch(() =>
      jsonResponse(200, { ...ISSUED_BILLING_KEY, methods: [{ type: 'BillingKeyPaymentMethodEasyPay' }] }),
    );

    expect(await createClient(fetchFn).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY })).toEqual({
      ok: true,
      billing: { billingKey: BILLING_KEY, cardIssuerCode: null, cardNumberMasked: null },
    });
  });

  it.each([
    ['삭제된 빌링키', { status: 'DELETED' }],
    ['다른 상점', { storeId: 'store-99999999-2222-3333-4444-555555555555' }],
    ['다른 고객', { customer: { id: 'other-customer-key-0000000000' } }],
    ['고객 없음', { customer: undefined }],
  ])('%s면 BILLING_KEY_MISMATCH (CUSTOMER_KEY_MISMATCH로 안내)', async (_name, override) => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...ISSUED_BILLING_KEY, ...override }));
    const result = await createClient(fetchFn).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY });

    expect(result).toEqual({ ok: false, code: BILLING_KEY_MISMATCH_CODE, httpStatus: null });
    expect(mapPaymentErrorCode(BILLING_KEY_MISMATCH_CODE)).toBe(BillingErrorCode.CUSTOMER_KEY_MISMATCH);
  });

  it('없는 빌링키(404)도 남의 빌링키와 같은 BILLING_KEY_MISMATCH', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(404, { type: 'BILLING_KEY_NOT_FOUND' }));

    expect(await createClient(fetchFn).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY })).toEqual({
      ok: false,
      code: BILLING_KEY_MISMATCH_CODE,
      httpStatus: 404,
    });
  });

  it('잘못된 입력은 호출하지 않는다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, ISSUED_BILLING_KEY));
    const client = createClient(fetchFn);

    expect((await client.verifyBillingKey({ billingKey: '', customerKey: CUSTOMER_KEY })).ok).toBe(false);
    expect((await client.verifyBillingKey({ billingKey: BILLING_KEY, customerKey: 'short' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('2xx인데 본문이 객체가 아니면 INVALID_RESPONSE', async () => {
    const { fetchFn } = createFakeFetch(() => new Response('not json', { status: 200 }));

    expect(await createClient(fetchFn).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY })).toEqual({
      ok: false,
      code: PAYMENT_INVALID_RESPONSE_CODE,
      httpStatus: 200,
    });
  });
});

describe('chargeBilling', () => {
  it('빌링키 결제 본문을 보내고 결제 상세를 읽어 승인 결과를 돌려준다', async () => {
    const { calls, fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, PAID_PAYMENT));
    const result = await createClient(fetchFn).chargeBilling({ ...chargeRequest, customerEmail: 'hiker@example.com' });

    expect(calls[0]?.url).toBe(PAY_URL);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toEqual({
      storeId: STORE_ID,
      billingKey: BILLING_KEY,
      orderName: 'Trail Studio Plus 월 구독',
      amount: { total: 4900 },
      currency: 'KRW',
      customer: { id: CUSTOMER_KEY, name: { full: '김등산' }, phoneNumber: '01012345678', email: 'hiker@example.com' },
    });
    expect(calls[1]?.url).toBe(GET_PAYMENT_URL);
    expect(calls[1]?.method).toBe('GET');
    expect(result).toEqual({
      ok: true,
      payment: {
        paymentKey: PAID_PAYMENT.transactionId,
        status: ProviderPaymentStatus.PAID,
        approvedAt: '2026-02-01T00:00:01Z',
        totalAmount: 4900,
        receiptUrl: 'https://receipt.example.test/fake',
        cardIssuerCode: 'SHINHAN_CARD',
        cardNumberMasked: '43301234****123*',
        isChannelAllowed: true,
      },
    });
    expect(JSON.stringify(result)).not.toContain('should-not-leak');
    // 결제 응답의 빌링키는 결과에 넣지 않는다 (청구 대조용으로만 쓴다)
    expect(JSON.stringify(result)).not.toContain(BILLING_KEY);
  });

  it('청구 전에 빌링키 발급 때 입력된 구매자 이름·휴대폰·이메일을 읽어 넣는다 (KG이니시스 필수 값)', async () => {
    const { calls, lookups, fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, PAID_PAYMENT));

    await createClient(fetchFn).chargeBilling(chargeRequest);
    expect(lookups.map((call) => call.url)).toEqual([
      `https://api.portone.io/billing-keys/${BILLING_KEY}?storeId=${STORE_ID}`,
    ]);
    expect((calls[0]?.body as Record<string, unknown>).customer).toEqual({
      id: CUSTOMER_KEY,
      name: { full: '김등산' },
      phoneNumber: '01012345678',
      email: 'issued@example.com',
    });
  });

  it.each([
    ['조회 실패', () => jsonResponse(500, { type: 'INTERNAL' })],
    ['구매자 정보 없음', () => jsonResponse(200, { ...ISSUED_BILLING_KEY, customer: undefined })],
    ['형식이 틀린 값', () => jsonResponse(200, { ...ISSUED_BILLING_KEY, customer: { id: CUSTOMER_KEY, name: 1, phoneNumber: '' } })],
  ])('구매자 정보 %s면 id만 넣고 청구를 이어 간다', async (_name, lookup) => {
    const { calls, fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, PAID_PAYMENT), lookup);
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect((calls[0]?.body as Record<string, unknown>).customer).toEqual({ id: CUSTOMER_KEY });
    expect(result.ok).toBe(true);
  });

  it('ALREADY_PAID면 결제 상세를 읽어 이전 시도의 승인을 돌려준다', async () => {
    const { calls, fetchFn } = createChargeFetch(
      () => jsonResponse(409, { type: 'ALREADY_PAID' }),
      () => jsonResponse(200, PAID_PAYMENT),
    );
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('승인 금액이 요청과 다르면 결제를 담은 AMOUNT_MISMATCH', async () => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, () =>
      jsonResponse(200, { ...PAID_PAYMENT, amount: { ...PAID_PAYMENT.amount, total: 49000 } }),
    );
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(isNeedsReview(result)).toBe(true);
    expect(result).toMatchObject({
      ok: false,
      code: PAYMENT_AMOUNT_MISMATCH_CODE,
      httpStatus: null,
      reviewReason: ReviewReason.AMOUNT_MISMATCH,
    });
    expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(false);

    if (isNeedsReview(result)) {
      expect(result.approvedPayment.totalAmount).toBe(49000);
    }
  });

  it('청구 뒤 상세가 일부 취소면 운영자 확인용 AMOUNT_MISMATCH', async () => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, { ...PAID_PAYMENT, status: 'PARTIAL_CANCELLED' }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(isNeedsReview(result)).toBe(true);
    expect(result).toMatchObject({ reviewReason: ReviewReason.AMOUNT_MISMATCH });
  });

  it.each(['FAILED', 'CANCELLED'])('청구 뒤 상세가 %s면 확정 실패 PAYMENT_NOT_PAID', async (status) => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, { ...PAID_PAYMENT, status }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_NOT_PAID_CODE, httpStatus: null });
    expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(false);
  });

  it.each(['READY', 'PAY_PENDING', 'PENDING', 'VIRTUAL_ACCOUNT_ISSUED'])(
    '청구 뒤 상세가 %s면 결과 불명 PAYMENT_NOT_SETTLED',
    async (status) => {
      const { fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, { ...PAID_PAYMENT, status }));
      const result = await createClient(fetchFn).chargeBilling(chargeRequest);

      expect(result).toEqual({ ok: false, code: PAYMENT_NOT_SETTLED_CODE, httpStatus: null });
      expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(true);
    },
  );

  it.each([
    ['조회 5xx', () => jsonResponse(503, { type: 'UNKNOWN' })],
    ['조회 404', () => jsonResponse(404, { type: 'PAYMENT_NOT_FOUND' })],
    ['조회 본문 해석 불가', () => jsonResponse(200, { status: 'PAID' })],
    ['모르는 상태', () => jsonResponse(200, { ...PAID_PAYMENT, status: 'SOMETHING_NEW' })],
  ])('청구 200 뒤 %s면 결과 불명 PAYMENT_LOOKUP_FAILED', async (_name, lookup) => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, lookup);
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_LOOKUP_FAILED_CODE, httpStatus: null });
    expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(true);
  });

  it('청구 2xx인데 본문을 해석할 수 없으면 조회 없이 INVALID_RESPONSE (결과 불명)', async () => {
    const { calls, fetchFn } = createChargeFetch(
      () => new Response('not json', { status: 200 }),
      () => jsonResponse(200, PAID_PAYMENT),
    );
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_INVALID_RESPONSE_CODE, httpStatus: 200 });
    expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(true);
    expect(calls).toHaveLength(1);
  });

  describe('PG_PROVIDER(502)', () => {
    const pgError = () => jsonResponse(502, { type: 'PG_PROVIDER', message: '한도 초과', pgCode: '51', pgMessage: '잔액 부족' });

    it('조회가 FAILED면 카드 거절 확정 (CARD_REJECTED)', async () => {
      const { fetchFn } = createChargeFetch(pgError, () => jsonResponse(200, { ...PAID_PAYMENT, status: 'FAILED' }));
      const result = await createClient(fetchFn).chargeBilling(chargeRequest);

      expect(result).toEqual({ ok: false, code: PG_REJECTED_CODE, httpStatus: null });
      expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(false);
      expect(mapPaymentErrorCode(PG_REJECTED_CODE)).toBe(BillingErrorCode.CARD_REJECTED);
      expect(JSON.stringify(result)).not.toContain('잔액');
    });

    it('조회가 PAID면 성공', async () => {
      const { fetchFn } = createChargeFetch(pgError, () => jsonResponse(200, PAID_PAYMENT));

      expect((await createClient(fetchFn).chargeBilling(chargeRequest)).ok).toBe(true);
    });

    it.each([
      ['진행 중', () => jsonResponse(200, { ...PAID_PAYMENT, status: 'READY' })],
      ['결제 없음', () => jsonResponse(404, { type: 'PAYMENT_NOT_FOUND' })],
      ['조회 실패', () => jsonResponse(500, { type: 'UNKNOWN' })],
    ])('조회가 %s면 결과 불명', async (_name, lookup) => {
      const { fetchFn } = createChargeFetch(pgError, lookup);
      const result = await createClient(fetchFn).chargeBilling(chargeRequest);

      expect(result).toEqual({ ok: false, code: 'PG_PROVIDER', httpStatus: 502 });
      expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(true);
    });
  });

  it.each(['BILLING_KEY_NOT_FOUND', 'BILLING_KEY_ALREADY_DELETED'])(
    '%s면 결제 수단 없음 확정 실패 (BILLING_KEY_MISSING)',
    async (type) => {
      const { calls, fetchFn } = createChargeFetch(() => jsonResponse(404, { type }), () => jsonResponse(200, PAID_PAYMENT));
      const result = await createClient(fetchFn).chargeBilling(chargeRequest);

      expect(result).toEqual({ ok: false, code: BILLING_KEY_MISSING_CODE, httpStatus: 404 });
      expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(false);
      expect(calls).toHaveLength(1);
    },
  );

  it.each([
    [400, 'INVALID_REQUEST'],
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
    [404, 'CHANNEL_NOT_FOUND'],
    [409, 'MAX_TRANSACTION_COUNT_REACHED'],
  ])('그 밖의 4xx(%i %s)는 확정 실패 PAYMENT_FAILED', async (status, type) => {
    const { fetchFn } = createChargeFetch(() => jsonResponse(status, { type }), () => jsonResponse(200, PAID_PAYMENT));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: type, httpStatus: status });
    expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(false);
    expect(mapPaymentErrorCode(type)).toBe(BillingErrorCode.PAYMENT_FAILED);
  });

  it('PG_PROVIDER가 아닌 5xx는 결과 불명', async () => {
    const { fetchFn } = createChargeFetch(() => jsonResponse(500, { type: 'UNKNOWN' }), () => jsonResponse(200, PAID_PAYMENT));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null })).toBe(true);
  });

  it('잘못된 요청(금액·주문번호·이메일)은 호출하지 않는다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, {}));
    const client = createClient(fetchFn);

    expect((await client.chargeBilling({ ...chargeRequest, amount: 0 })).ok).toBe(false);
    expect((await client.chargeBilling({ ...chargeRequest, amount: 4900.5 })).ok).toBe(false);
    expect((await client.chargeBilling({ ...chargeRequest, orderId: 'bad id!' })).ok).toBe(false);
    expect((await client.chargeBilling({ ...chargeRequest, customerEmail: '' })).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('findPaymentByOrderId', () => {
  it('결제 조회 주소를 부르고 상태를 정규화한다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, PAID_PAYMENT));
    const result = await createClient(fetchFn).findPaymentByOrderId(ORDER_ID);

    expect(calls[0]?.url).toBe(GET_PAYMENT_URL);
    expect(result).toMatchObject({ ok: true, payment: { status: ProviderPaymentStatus.PAID, totalAmount: 4900 } });
  });

  it.each([
    ['READY', ProviderPaymentStatus.IN_PROGRESS],
    ['PAY_PENDING', ProviderPaymentStatus.IN_PROGRESS],
    ['PENDING', ProviderPaymentStatus.IN_PROGRESS],
    ['VIRTUAL_ACCOUNT_ISSUED', ProviderPaymentStatus.IN_PROGRESS],
    ['FAILED', ProviderPaymentStatus.FAILED],
    ['CANCELLED', ProviderPaymentStatus.CANCELLED],
    ['PARTIAL_CANCELLED', ProviderPaymentStatus.PARTIAL_CANCELLED],
  ])('포트원 상태 %s → %s', async (status, expected) => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...PAID_PAYMENT, status, paidAt: undefined }));
    const result = await createClient(fetchFn).findPaymentByOrderId(ORDER_ID);

    expect(result).toMatchObject({ ok: true, payment: { status: expected, approvedAt: null } });
  });

  it('404 PAYMENT_NOT_FOUND는 결제 없음(null)', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(404, { type: 'PAYMENT_NOT_FOUND' }));

    expect(await createClient(fetchFn).findPaymentByOrderId(ORDER_ID)).toEqual({ ok: true, payment: null });
  });

  it('PAYMENT_NOT_FOUND가 아닌 404·그 밖의 실패는 실패 결과', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(404, {}));

    expect(await createClient(fetchFn).findPaymentByOrderId(ORDER_ID)).toEqual({
      ok: false,
      code: 'UNKNOWN_ERROR',
      httpStatus: 404,
    });
  });

  it('필수 필드(transactionId·amount.total)가 없으면 INVALID_RESPONSE', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...PAID_PAYMENT, transactionId: undefined }));

    expect(await createClient(fetchFn).findPaymentByOrderId(ORDER_ID)).toEqual({
      ok: false,
      code: PAYMENT_INVALID_RESPONSE_CODE,
      httpStatus: 200,
    });
  });

  it('카드가 아닌 결제수단이면 카드 정보는 null', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...PAID_PAYMENT, method: { type: 'PaymentMethodEasyPay' } }));

    expect(await createClient(fetchFn).findPaymentByOrderId(ORDER_ID)).toMatchObject({
      ok: true,
      payment: { cardIssuerCode: null, cardNumberMasked: null },
    });
  });
});

describe('deleteBillingKey', () => {
  it('DELETE /billing-keys/{billingKey}에 storeId·사유를 붙인다', async () => {
    const { calls, fetchFn } = createFakeFetch(() => jsonResponse(200, { deletedAt: '2026-02-01T00:00:00Z' }));

    expect(await createClient(fetchFn).deleteBillingKey(BILLING_KEY)).toEqual({ ok: true });

    const url = new URL(calls[0]?.url ?? '');

    expect(calls[0]?.method).toBe('DELETE');
    expect(url.pathname).toBe(`/billing-keys/${BILLING_KEY}`);
    expect(url.searchParams.get('storeId')).toBe(STORE_ID);
    expect(url.searchParams.get('reason')).not.toBeNull();
  });

  it('이미 삭제된 빌링키(409)는 성공으로 본다', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(409, { type: 'BILLING_KEY_ALREADY_DELETED' }));

    expect(await createClient(fetchFn).deleteBillingKey(BILLING_KEY)).toEqual({ ok: true });
  });

  it('그 밖의 오류는 실패 결과', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(404, { type: 'BILLING_KEY_NOT_ISSUED' }));

    expect(await createClient(fetchFn).deleteBillingKey(BILLING_KEY)).toEqual({
      ok: false,
      code: 'BILLING_KEY_NOT_ISSUED',
      httpStatus: 404,
    });
  });
});

describe('isOutcomeUnknown·mapPaymentErrorCode', () => {
  it('성공은 결과 불명이 아니다', () => {
    expect(isOutcomeUnknown({ ok: true })).toBe(false);
  });

  it('모르는 코드는 PAYMENT_FAILED', () => {
    expect(mapPaymentErrorCode('SOMETHING')).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(mapPaymentErrorCode(BILLING_KEY_MISSING_CODE)).toBe(BillingErrorCode.PAYMENT_FAILED);
  });
});

/** 결과 불명 판정용 (성공이 아닌 결과만 넘긴다) */
const isUnknown = (result: ChargeBillingResult): boolean =>
  isOutcomeUnknown(result as { ok: false; code: string; httpStatus: number | null });

describe('테스트 채널 (PORTONE_ALLOW_TEST_CHANNEL)', () => {
  const verifyWith = async (override: Record<string, unknown>, allowTestChannel?: boolean) => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...ISSUED_BILLING_KEY, ...override }));

    return createClient(fetchFn, allowTestChannel).verifyBillingKey({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY });
  };

  it.each([
    ['테스트 채널', { channels: [TEST_CHANNEL] }],
    ['실 연동·테스트 채널이 섞임', { channels: [LIVE_CHANNEL, TEST_CHANNEL] }],
    ['채널 목록이 비어 있음', { channels: [] }],
    ['채널 목록 없음', { channels: undefined }],
    ['채널 type 없음', { channels: [{ ...LIVE_CHANNEL, type: undefined }] }],
    ['모르는 채널 type', { channels: [{ ...LIVE_CHANNEL, type: 'SANDBOX' }] }],
  ])('허용이 꺼져 있으면 %s 빌링키는 BILLING_KEY_MISMATCH', async (_name, override) => {
    expect(await verifyWith(override)).toEqual({ ok: false, code: BILLING_KEY_MISMATCH_CODE, httpStatus: null });
  });

  it('허용이 켜져 있으면 테스트 채널 빌링키도 받는다', async () => {
    expect(await verifyWith({ channels: [TEST_CHANNEL] }, true)).toMatchObject({ ok: true });
  });

  it('조회 응답의 billingKey가 요청한 빌링키와 다르면 BILLING_KEY_MISMATCH', async () => {
    expect(await verifyWith({ billingKey: 'billing-key-someone-else' })).toEqual({
      ok: false,
      code: BILLING_KEY_MISMATCH_CODE,
      httpStatus: null,
    });
  });

  it.each([
    ['청구 200', PAY_SUCCESS],
    ['ALREADY_PAID', () => jsonResponse(409, { type: 'ALREADY_PAID' })],
    ['PG_PROVIDER', () => jsonResponse(502, { type: 'PG_PROVIDER' })],
  ])('%s 뒤 테스트 채널 PAID는 성공이 아니라 운영자 확인(TEST_CHANNEL)', async (_name, charge) => {
    const { calls, fetchFn } = createChargeFetch(charge, () => jsonResponse(200, { ...PAID_PAYMENT, channel: TEST_CHANNEL }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(isNeedsReview(result)).toBe(true);
    expect(result).toMatchObject({
      ok: false,
      code: PAYMENT_TEST_CHANNEL_CODE,
      reviewReason: ReviewReason.TEST_CHANNEL,
      approvedPayment: { isChannelAllowed: false },
    });
    expect(isUnknown(result)).toBe(false);
    // 새 주문번호로 다시 청구하지 않는다 — 청구 1번 + 조회 1번뿐
    expect(calls).toHaveLength(2);
  });

  it('채널 정보가 없는 PAID도 LIVE가 아닌 것으로 보고 운영자 확인', async () => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, { ...PAID_PAYMENT, channel: undefined }));

    expect(await createClient(fetchFn).chargeBilling(chargeRequest)).toMatchObject({ reviewReason: ReviewReason.TEST_CHANNEL });
  });

  it('테스트 채널의 일부 취소도 TEST_CHANNEL 사유로 운영자 확인', async () => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, () =>
      jsonResponse(200, { ...PAID_PAYMENT, status: 'PARTIAL_CANCELLED', channel: TEST_CHANNEL }),
    );

    expect(await createClient(fetchFn).chargeBilling(chargeRequest)).toMatchObject({ reviewReason: ReviewReason.TEST_CHANNEL });
  });

  it.each([
    ['청구 200', PAY_SUCCESS],
    ['ALREADY_PAID', () => jsonResponse(409, { type: 'ALREADY_PAID' })],
  ])('허용이 켜져 있으면 %s 뒤 테스트 채널 PAID도 성공', async (_name, charge) => {
    const { fetchFn } = createChargeFetch(charge, () => jsonResponse(200, { ...PAID_PAYMENT, channel: TEST_CHANNEL }));

    expect(await createClient(fetchFn, true).chargeBilling(chargeRequest)).toMatchObject({
      ok: true,
      payment: { isChannelAllowed: true },
    });
  });

  it('결제 조회는 채널이 LIVE가 아니면 isChannelAllowed false, 허용이 켜져 있으면 true', async () => {
    const { fetchFn } = createFakeFetch(() => jsonResponse(200, { ...PAID_PAYMENT, channel: TEST_CHANNEL }));

    expect(await createClient(fetchFn).findPaymentByOrderId(ORDER_ID)).toMatchObject({
      ok: true,
      payment: { isChannelAllowed: false },
    });
    expect(await createClient(fetchFn, true).findPaymentByOrderId(ORDER_ID)).toMatchObject({
      ok: true,
      payment: { isChannelAllowed: true },
    });
  });
});

describe('청구한 빌링키와 결제의 빌링키 대조', () => {
  it.each([
    ['청구 200', PAY_SUCCESS],
    ['ALREADY_PAID', () => jsonResponse(409, { type: 'ALREADY_PAID' })],
    ['PG_PROVIDER', () => jsonResponse(502, { type: 'PG_PROVIDER' })],
  ])('%s 뒤 결제의 billingKey가 다르면 성공이 아니라 운영자 확인(PAYMENT_BILLING_KEY_MISMATCH)', async (_name, charge) => {
    const { fetchFn } = createChargeFetch(charge, () =>
      jsonResponse(200, { ...PAID_PAYMENT, billingKey: 'billing-key-prepaid-by-someone-else' }),
    );
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toMatchObject({
      ok: false,
      code: PAYMENT_BILLING_KEY_MISMATCH_CODE,
      reviewReason: ReviewReason.PAYMENT_BILLING_KEY_MISMATCH,
    });
    expect(JSON.stringify(result)).not.toContain('billing-key-prepaid-by-someone-else');
  });

  it('결제 응답에 billingKey가 없으면 대조하지 않는다', async () => {
    const { fetchFn } = createChargeFetch(PAY_SUCCESS, () => jsonResponse(200, { ...PAID_PAYMENT, billingKey: undefined }));

    expect((await createClient(fetchFn).chargeBilling(chargeRequest)).ok).toBe(true);
  });
});

describe('ALREADY_PAID·PG_PROVIDER 뒤 조회 결과', () => {
  const alreadyPaid = () => jsonResponse(409, { type: 'ALREADY_PAID' });
  const pgError = () => jsonResponse(502, { type: 'PG_PROVIDER' });

  it('ALREADY_PAID 뒤 조회가 FAILED면 확정 실패 PAYMENT_NOT_PAID', async () => {
    const { fetchFn } = createChargeFetch(alreadyPaid, () => jsonResponse(200, { ...PAID_PAYMENT, status: 'FAILED' }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_NOT_PAID_CODE, httpStatus: null });
    expect(isUnknown(result)).toBe(false);
  });

  it('ALREADY_PAID 뒤 조회가 끝나지 않은 상태면 결과 불명 PAYMENT_NOT_SETTLED', async () => {
    const { fetchFn } = createChargeFetch(alreadyPaid, () => jsonResponse(200, { ...PAID_PAYMENT, status: 'READY' }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_NOT_SETTLED_CODE, httpStatus: null });
    expect(isUnknown(result)).toBe(true);
  });

  it('ALREADY_PAID 뒤 결제가 없으면(404) 결과 불명 PAYMENT_LOOKUP_FAILED', async () => {
    const { fetchFn } = createChargeFetch(alreadyPaid, () => jsonResponse(404, { type: 'PAYMENT_NOT_FOUND' }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: PAYMENT_LOOKUP_FAILED_CODE, httpStatus: null });
    expect(isUnknown(result)).toBe(true);
  });

  it.each(['CANCELLED', 'PARTIAL_CANCELLED'])('PG_PROVIDER 뒤 조회가 %s면 결과 불명 (PENDING 조회에 맡긴다)', async (status) => {
    const { fetchFn } = createChargeFetch(pgError, () => jsonResponse(200, { ...PAID_PAYMENT, status }));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toEqual({ ok: false, code: 'PG_PROVIDER', httpStatus: 502 });
    expect(isUnknown(result)).toBe(true);
  });
});

describe('청구 4xx 분류', () => {
  it.each([
    ['JSON이 아닌 4xx', () => new Response('<html>Bad Request</html>', { status: 400 })],
    ['본문 없는 4xx', () => new Response(null, { status: 403 })],
    ['type이 없는 4xx', () => jsonResponse(409, { message: 'unknown' })],
    ['408', () => new Response('timeout', { status: 408 })],
    ['type이 있는 408', () => jsonResponse(408, { type: 'INVALID_REQUEST' })],
  ])('%s는 확정 실패가 아니라 결과 불명 UNRECOGNIZED_ERROR', async (_name, charge) => {
    const { calls, fetchFn } = createChargeFetch(charge, () => jsonResponse(200, PAID_PAYMENT));
    const result = await createClient(fetchFn).chargeBilling(chargeRequest);

    expect(result).toMatchObject({ ok: false, code: PAYMENT_UNRECOGNIZED_ERROR_CODE });
    expect(isUnknown(result)).toBe(true);
    expect(mapPaymentErrorCode(PAYMENT_UNRECOGNIZED_ERROR_CODE)).toBe(BillingErrorCode.PAYMENT_FAILED);
    expect(calls).toHaveLength(1);
  });

  it.each(['UNAUTHORIZED', 'FORBIDDEN', 'CHANNEL_NOT_FOUND', PAYMENT_NOT_CONFIGURED_CODE])(
    '%s는 운영자 설정 오류',
    (code) => {
      expect(isProviderConfigError({ ok: false, code, httpStatus: 401 })).toBe(true);
    },
  );

  it('카드 거절·결과 불명·성공은 운영자 설정 오류가 아니다', () => {
    expect(isProviderConfigError({ ok: true })).toBe(false);
    expect(isProviderConfigError({ ok: false, code: PG_REJECTED_CODE, httpStatus: null })).toBe(false);
    expect(isProviderConfigError({ ok: false, code: 'INVALID_REQUEST', httpStatus: 400 })).toBe(false);
  });
});
