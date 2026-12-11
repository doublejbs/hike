import { describe, expect, it, vi } from 'vitest';
import { BillingErrorCode } from '../supabase/functions/_shared/BillingErrorCode.ts';
import type { BillingEnv } from '../supabase/functions/_shared/BillingEnv.ts';
import { createBillingFunctionHandler } from '../supabase/functions/_shared/BillingFunctionFactory.ts';
import type { BillingRuntime } from '../supabase/functions/_shared/BillingFunctionFactory.ts';
import { BillingFunctionName } from '../supabase/functions/_shared/BillingFunctionName.ts';
import {
  CORS_ALLOWED_HEADERS,
  createCronFunctionHandler,
  createUserFunctionHandler,
  createWebhookFunctionHandler,
  readBearerToken,
  readBoundedText,
} from '../supabase/functions/_shared/BillingHttp.ts';
import type { UserAction } from '../supabase/functions/_shared/BillingHttp.ts';
import { BillingStoreError } from '../supabase/functions/_shared/BillingStoreError.ts';
import type { RpcFn } from '../supabase/functions/_shared/SupabaseBillingStore.ts';

const ORIGIN = 'https://ridgeline.example.test';
const USER_ID = '7d1f6c1e-0d1f-4a35-9a51-6a3a3c2b9f10';
const TOKEN = 'fake.jwt.token';
const CRON_SECRET = 'fake-cron-secret-value';
const URL = 'https://project.example.test/functions/v1/billing-prepare';

const post = (body: string | null, headers: Record<string, string> = {}): Request =>
  new Request(URL, {
    method: 'POST',
    headers: { origin: ORIGIN, authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...headers },
    body,
  });

const createHandler = (action: UserAction = async (userId, body) => ({ status: 200, body: { userId, body } })) => {
  const verifyAccessToken = vi.fn(async (token: string) => (token === TOKEN ? USER_ID : null));
  const log = vi.fn();
  const handler = createUserFunctionHandler({ allowedOrigins: ` ${ORIGIN} , https://other.test`, verifyAccessToken, action, log });

  return { handler, verifyAccessToken, log };
};

describe('사용자 함수 HTTP (prepare·confirm·cancel·resume)', () => {
  it('허용 origin의 OPTIONS preflight는 204와 CORS 헤더', async () => {
    const { handler } = createHandler();
    const response = await handler(new Request(URL, { method: 'OPTIONS', headers: { origin: ORIGIN } }));

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(response.headers.get('access-control-allow-headers')).toBe(CORS_ALLOWED_HEADERS);
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
    expect(response.headers.get('vary')).toBe('Origin');
  });

  it('허용하지 않는 origin은 403이고 CORS 헤더가 없다 (preflight·본 요청 모두)', async () => {
    const { handler, verifyAccessToken } = createHandler();
    const preflight = await handler(new Request(URL, { method: 'OPTIONS', headers: { origin: 'https://evil.test' } }));
    const actual = await handler(post('{}', { origin: 'https://evil.test' }));

    expect(preflight.status).toBe(403);
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
    expect(actual.status).toBe(403);
    expect(actual.headers.get('access-control-allow-origin')).toBeNull();
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('검증된 JWT의 사용자 ID만 쓴다 (본문의 user id는 무시)', async () => {
    const { handler } = createHandler();
    const response = await handler(post(JSON.stringify({ interval: 'MONTH', userId: 'attacker' })));

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ userId: USER_ID, body: { interval: 'MONTH', userId: 'attacker' } });
  });

  it('Authorization이 없거나 검증에 실패하면 401 UNAUTHORIZED', async () => {
    const action = vi.fn<UserAction>();
    const { handler } = createHandler(action);

    for (const headers of [{ authorization: '' }, { authorization: 'Basic abc' }, { authorization: 'Bearer wrong' }]) {
      const response = await handler(post('{}', headers));

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ code: BillingErrorCode.UNAUTHORIZED });
    }

    expect(action).not.toHaveBeenCalled();
  });

  it('POST 외 메서드는 405', async () => {
    const { handler } = createHandler();

    expect((await handler(new Request(URL, { method: 'GET', headers: { origin: ORIGIN } }))).status).toBe(405);
  });

  it('4 KB 넘는 본문·JSON 아님·배열은 400 INVALID_REQUEST, 빈 본문은 {}', async () => {
    const { handler } = createHandler();

    expect((await handler(post(JSON.stringify({ pad: 'x'.repeat(5000) })))).status).toBe(400);
    expect((await handler(post('not json'))).status).toBe(400);
    expect((await handler(post('[]'))).status).toBe(400);

    const empty = await handler(post(null));

    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ userId: USER_ID, body: {} });
  });

  it('Origin이 없는 요청(브라우저 밖)은 CORS 헤더 없이 처리한다', async () => {
    const { handler } = createHandler();
    const request = new Request(URL, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: '{}' });
    const response = await handler(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('처리 중 DB 오류는 500 UNKNOWN이고 코드만 기록한다', async () => {
    const { handler, log } = createHandler(async () => {
      throw new BillingStoreError('42501');
    });
    const response = await handler(post('{}'));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: BillingErrorCode.UNKNOWN });
    expect(log).toHaveBeenCalledWith('unexpected_error', { code: '42501' });
  });

  it('서버 설정이 없으면 503 NOT_CONFIGURED', async () => {
    const handler = createUserFunctionHandler({ allowedOrigins: ORIGIN, verifyAccessToken: null, action: null, log: vi.fn() });
    const response = await handler(post('{}'));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: BillingErrorCode.NOT_CONFIGURED });
  });
});

describe('readBearerToken·readBoundedText', () => {
  it('Bearer 토큰만 꺼낸다', () => {
    expect(readBearerToken(`Bearer ${TOKEN}`)).toBe(TOKEN);
    expect(readBearerToken(`bearer  ${TOKEN}`)).toBe(TOKEN);
    expect(readBearerToken(null)).toBeNull();
    expect(readBearerToken('Bearer a b')).toBeNull();
  });

  it('Content-Length가 크면 읽지 않고, 스트림이 넘으면 끊는다', async () => {
    const declared = new Request(URL, { method: 'POST', headers: { 'content-length': '9999' }, body: '{}' });

    expect(await readBoundedText(declared, 4096)).toBeNull();

    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(new Uint8Array(3000));
        controller.enqueue(new Uint8Array(3000));
        controller.close();
      },
    });
    const streamed = new Request(URL, { method: 'POST', body: stream, duplex: 'half' } as RequestInit);

    expect(await readBoundedText(streamed, 4096)).toBeNull();
  });

  it('UTF-8이 아니면 null', async () => {
    const request = new Request(URL, { method: 'POST', body: new Uint8Array([0xff, 0xfe]) });

    expect(await readBoundedText(request, 4096)).toBeNull();
  });
});

describe('billing-renew HTTP', () => {
  const run = vi.fn(async () => ({ status: 200, body: { charged: 0 } }));
  const cronRequest = (headers: Record<string, string> = {}, method = 'POST') =>
    new Request('https://project.example.test/functions/v1/billing-renew', { method, headers });

  it('x-cron-secret이 같을 때만 실행한다', async () => {
    const handler = createCronFunctionHandler({ cronSecret: CRON_SECRET, run, log: vi.fn() });

    expect((await handler(cronRequest())).status).toBe(401);
    expect((await handler(cronRequest({ 'x-cron-secret': 'wrong' }))).status).toBe(401);
    expect((await handler(cronRequest({ 'x-cron-secret': `${CRON_SECRET}x` }))).status).toBe(401);
    expect(run).not.toHaveBeenCalled();

    const response = await handler(cronRequest({ 'x-cron-secret': CRON_SECRET }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ charged: 0 });
  });

  it('비밀이 비어 있으면 항상 401', async () => {
    const handler = createCronFunctionHandler({ cronSecret: '', run, log: vi.fn() });

    expect((await handler(cronRequest({ 'x-cron-secret': '' }))).status).toBe(401);
  });

  it('POST 외는 405', async () => {
    const handler = createCronFunctionHandler({ cronSecret: CRON_SECRET, run, log: vi.fn() });

    expect((await handler(cronRequest({ 'x-cron-secret': CRON_SECRET }, 'GET'))).status).toBe(405);
  });
});

describe('billing-webhook HTTP', () => {
  it('원문 본문과 서명 헤더를 그대로 넘긴다', async () => {
    const handle = vi.fn(async () => ({ status: 200, body: { ok: true } }));
    const handler = createWebhookFunctionHandler({ handle, log: vi.fn() });
    const payload = '{"type":"BillingKey.Deleted" ,"data":{}}';
    const response = await handler(
      new Request('https://project.example.test/functions/v1/billing-webhook', {
        method: 'POST',
        headers: {
          'webhook-id': 'msg_abc',
          'webhook-timestamp': '1764723600',
          'webhook-signature': 'v1,abc',
        },
        body: payload,
      }),
    );

    expect(response.status).toBe(200);
    expect(handle).toHaveBeenCalledWith({
      payload,
      webhookId: 'msg_abc',
      webhookTimestamp: '1764723600',
      webhookSignature: 'v1,abc',
    });
  });
});

describe('createBillingFunctionHandler (조립)', () => {
  const env: BillingEnv = {
    supabaseUrl: 'https://project.example.test',
    serviceKey: 'fake-service-key',
    portOneApiSecret: 'fake-portone-secret',
    portOneStoreId: 'store-11111111-2222-3333-4444-555555555555',
    portOneAllowTestChannel: false,
    webhookSecret: 'whsec_ZmFrZS13ZWJob29rLWtleQ==',
    cronSecret: CRON_SECRET,
    allowedOrigins: ORIGIN,
  };

  const createRuntime = (rpc: RpcFn | null): BillingRuntime => ({
    rpc,
    verifyAccessToken: rpc === null ? null : async (token) => (token === TOKEN ? USER_ID : null),
    fetchFn: vi.fn(async () => new Response('{}')),
    now: () => Date.parse('2026-12-03T01:00:00Z'),
    createUuid: () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    log: vi.fn(),
  });

  it('billing-prepare: 서비스 키 RPC로 customerKey를 만든다', async () => {
    const rpc = vi.fn<RpcFn>(async (name) => {
      if (name === 'ridgeline_billing_find_subscription') {
        return { data: [], error: null };
      }

      return { data: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', error: null };
    });
    const handler = createBillingFunctionHandler(BillingFunctionName.PREPARE, env, createRuntime(rpc));
    const response = await handler(post(JSON.stringify({ interval: 'MONTH' })));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ customerKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
    expect(rpc).toHaveBeenCalledWith('ridgeline_billing_ensure_customer', {
      p_user_id: USER_ID,
      p_customer_key: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    });
  });

  it('서버 설정이 없으면 모든 함수가 503 (renew·webhook은 인증 뒤)', async () => {
    for (const name of [BillingFunctionName.PREPARE, BillingFunctionName.CONFIRM, BillingFunctionName.CANCEL, BillingFunctionName.RESUME]) {
      const handler = createBillingFunctionHandler(name, env, createRuntime(null));

      expect((await handler(post('{}'))).status).toBe(503);
    }

    const renew = createBillingFunctionHandler(BillingFunctionName.RENEW, env, createRuntime(null));

    expect(
      (await renew(new Request(URL, { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } }))).status,
    ).toBe(503);
  });

  it('billing-webhook: 웹훅 시크릿으로 서명을 검증한다 (틀리면 401)', async () => {
    const handler = createBillingFunctionHandler(BillingFunctionName.WEBHOOK, env, createRuntime(vi.fn<RpcFn>()));
    const response = await handler(
      new Request(URL, {
        method: 'POST',
        headers: { 'webhook-id': 'msg_abc', 'webhook-timestamp': '1764723600', 'webhook-signature': 'v1,AAAA' },
        body: '{}',
      }),
    );

    expect(response.status).toBe(401);
  });
});
