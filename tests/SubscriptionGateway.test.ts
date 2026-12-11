import { describe, expect, it, vi } from 'vitest';
import { BillingCheckoutMode } from '@shared/billing/BillingCheckoutMode';
import { BillingErrorCode } from '@shared/billing/BillingErrorCode';
import { BillingRequestError, toBillingErrorCode } from '@shared/billing/BillingRequestError';
import { PlanInterval } from '@shared/billing/PlanInterval';
import { SubscriptionStatus } from '@shared/billing/SubscriptionStatus';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import { CloudRequestError } from '@renderer/cloud/CloudRequestError';
import { CloudTable } from '@renderer/cloud/CloudTable';
import { SubscriptionRepository } from '@renderer/cloud/SubscriptionRepository';
import type { BillingFunctionsClient } from '@renderer/cloud/SupabaseBillingGateway';
import {
  createPlatformBillingGateway,
  createSupabaseBillingGateway,
  readBillingErrorCode,
} from '@renderer/cloud/SupabaseBillingGateway';
import { createFakeGateway } from './CloudFakes';
import { BILLING_KEY, CUSTOMER_KEY, createSubscriptionRow } from './SubscriptionFakes';

type InvokeResult = { data: unknown; error: unknown };

const createClient = (result: InvokeResult | (() => Promise<InvokeResult>)) => {
  const invoke = vi.fn(async () => (typeof result === 'function' ? result() : result));
  const client: BillingFunctionsClient = { functions: { invoke } };

  return { client, invoke };
};

/** functions-js FunctionsHttpError 모양 (context: Response) */
const createHttpError = (status: number, body: unknown) => ({
  name: 'FunctionsHttpError',
  message: 'Edge Function returned a non-2xx status code',
  context: new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  }),
});

const readRejection = async (promise: Promise<unknown>): Promise<BillingRequestError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof BillingRequestError) {
      return error;
    }

    throw error;
  }

  throw new Error('reject 하지 않았습니다');
};

describe('SupabaseBillingGateway — 요청', () => {
  it('billing-prepare에는 주기만 보내고 customerKey를 돌려준다', async () => {
    const { client, invoke } = createClient({ data: { customerKey: CUSTOMER_KEY }, error: null });

    await expect(createSupabaseBillingGateway(client).prepare(PlanInterval.MONTH)).resolves.toEqual({
      customerKey: CUSTOMER_KEY,
    });
    expect(invoke).toHaveBeenCalledWith('billing-prepare', { body: { interval: 'MONTH' } });
  });

  it('customerKey 형식이 틀리면 UNKNOWN', async () => {
    const { client } = createClient({ data: { customerKey: 'short' }, error: null });
    const error = await readRejection(createSupabaseBillingGateway(client).prepare(PlanInterval.YEAR));

    expect(error.code).toBe(BillingErrorCode.UNKNOWN);
  });

  it('billing-confirm·cancel·resume 본문과 `{ ok: true }` 확인', async () => {
    const { client, invoke } = createClient({ data: { ok: true }, error: null });
    const gateway = createSupabaseBillingGateway(client);

    await gateway.confirm({ billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY, interval: PlanInterval.YEAR });
    await gateway.cancel();
    await gateway.resume();

    expect(invoke.mock.calls).toEqual([
      ['billing-confirm', { body: { billingKey: BILLING_KEY, customerKey: CUSTOMER_KEY, interval: 'YEAR' } }],
      ['billing-cancel', { body: {} }],
      ['billing-resume', { body: {} }],
    ]);
  });

  it('성공 응답이 `{ ok: true }`가 아니면 UNKNOWN', async () => {
    const { client } = createClient({ data: 'ok', error: null });
    const error = await readRejection(createSupabaseBillingGateway(client).cancel());

    expect(error.code).toBe(BillingErrorCode.UNKNOWN);
  });
});

describe('SupabaseBillingGateway — 오류 해석', () => {
  it('비-2xx 본문의 `{ code }`를 쓴다', async () => {
    const { client } = createClient({ data: null, error: createHttpError(409, { code: 'ALREADY_SUBSCRIBED' }) });
    const error = await readRejection(createSupabaseBillingGateway(client).prepare(PlanInterval.MONTH));

    expect(error.code).toBe(BillingErrorCode.ALREADY_SUBSCRIBED);
    expect(error.message).toMatch(/[가-힣]/);
  });

  it('confirm 실패 메시지에 billingKey·customerKey가 없다', async () => {
    const { client } = createClient({ data: null, error: createHttpError(402, { code: 'CARD_REJECTED' }) });
    const error = await readRejection(
      createSupabaseBillingGateway(client).confirm({
        billingKey: BILLING_KEY,
        customerKey: CUSTOMER_KEY,
        interval: PlanInterval.MONTH,
      }),
    );

    expect(error.code).toBe(BillingErrorCode.CARD_REJECTED);
    expect(`${error.message} ${error.stack ?? ''}`).not.toContain(BILLING_KEY);
    expect(`${error.message} ${error.stack ?? ''}`).not.toContain(CUSTOMER_KEY);
  });

  it('모르는 code·해석할 수 없는 본문은 UNKNOWN, 401이면 UNAUTHORIZED', async () => {
    expect(await readBillingErrorCode(createHttpError(400, { code: 'SOMETHING_NEW' }))).toBe(BillingErrorCode.UNKNOWN);
    expect(await readBillingErrorCode(createHttpError(500, 'not json'))).toBe(BillingErrorCode.UNKNOWN);
    expect(await readBillingErrorCode(createHttpError(401, 'not json'))).toBe(BillingErrorCode.UNAUTHORIZED);
    expect(await readBillingErrorCode(createHttpError(401, { code: 'UNAUTHORIZED' }))).toBe(
      BillingErrorCode.UNAUTHORIZED,
    );
  });

  it('네트워크 실패는 NETWORK, Relay 오류 등은 UNKNOWN', async () => {
    expect(await readBillingErrorCode({ name: 'FunctionsFetchError', message: 'Failed to send a request' })).toBe(
      BillingErrorCode.NETWORK,
    );
    expect(await readBillingErrorCode(new TypeError('Failed to fetch'))).toBe(BillingErrorCode.NETWORK);
    expect(await readBillingErrorCode({ name: 'FunctionsRelayError', message: 'Relay Error' })).toBe(
      BillingErrorCode.UNKNOWN,
    );
    expect(await readBillingErrorCode('weird')).toBe(BillingErrorCode.UNKNOWN);
  });

  it('invoke가 던져도 분류해 BillingRequestError로 reject 한다', async () => {
    const { client } = createClient(async () => {
      throw new TypeError('Failed to fetch');
    });
    const error = await readRejection(createSupabaseBillingGateway(client).resume());

    expect(error.code).toBe(BillingErrorCode.NETWORK);
  });

  it('toBillingErrorCode: contextBridge를 건너 클래스가 사라져도 code를 읽는다', () => {
    expect(toBillingErrorCode(new BillingRequestError(BillingErrorCode.NETWORK))).toBe(BillingErrorCode.NETWORK);
    expect(toBillingErrorCode({ code: 'USER_CANCELED' })).toBe(BillingErrorCode.USER_CANCELED);
    expect(toBillingErrorCode(new Error('x'))).toBe(BillingErrorCode.UNKNOWN);
  });
});

describe('SubscriptionRepository', () => {
  it('행이 없으면 null', async () => {
    const fake = createFakeGateway();

    await expect(new SubscriptionRepository(fake.gateway).load()).resolves.toBeNull();
  });

  it('행을 검증해 Subscription으로 바꾼다', async () => {
    const fake = createFakeGateway();

    fake.setRows(CloudTable.SUBSCRIPTIONS, [createSubscriptionRow()]);

    await expect(new SubscriptionRepository(fake.gateway).load()).resolves.toMatchObject({
      planInterval: PlanInterval.MONTH,
      status: SubscriptionStatus.ACTIVE,
      cardNumberMasked: '43301234****123*',
    });
  });

  it('실패는 분류된 CloudRequestError로 reject 한다', async () => {
    const fake = createFakeGateway();

    fake.failNext('select', CloudErrorKind.FORBIDDEN);

    await expect(new SubscriptionRepository(fake.gateway).load()).rejects.toBeInstanceOf(CloudRequestError);
  });
});

describe('createPlatformBillingGateway — 데스크탑은 결제 함수를 만들지 않는다', () => {
  it('웹(IN_APP)만 게이트웨이를 만들고, 데스크탑(EXTERNAL_SITE)은 null — 어떤 billing-* 함수도 부를 수 없다', async () => {
    const { client, invoke } = createClient({ data: { ok: true }, error: null });
    const web = createPlatformBillingGateway({ mode: BillingCheckoutMode.IN_APP, isReady: true, subscribePageUrl: null }, client);
    const desktop = createPlatformBillingGateway(
      { mode: BillingCheckoutMode.EXTERNAL_SITE, isReady: true, subscribePageUrl: 'https://ridgeline.example.app/?subscribe=1' },
      client,
    );

    expect(desktop).toBeNull();
    expect(invoke).not.toHaveBeenCalled();

    await web?.cancel();

    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
