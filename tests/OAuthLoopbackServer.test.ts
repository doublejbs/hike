import { createServer, request } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { OAUTH_CALLBACK_PATH, OAUTH_LOOPBACK_HOST, OAUTH_LOOPBACK_PORT } from '@shared/cloud/OAuthCallback';
import {
  OAUTH_LOOPBACK_TIMEOUT_MS,
  createOAuthLoopbackServer,
  type OAuthLoopbackServer,
} from '../src/main/service/OAuthLoopbackServer';

interface HttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

interface RequestOptions {
  method?: string;
  host?: string;
  /** 덧붙일 요청 헤더 (Sec-Fetch-* 등) */
  headers?: Record<string, string>;
}

const PENDING = 'pending';
const SECRET_CODE = 'SECRETCODE1234567890';
const SECRET_STATE = 'SECRETSTATE0987';

const servers: OAuthLoopbackServer[] = [];
const blockers: Server[] = [];

/** 실제 http 요청 (Host 헤더를 직접 지정할 수 있게 node:http 사용) */
const send = async (
  port: number,
  path: string,
  { method = 'GET', host, headers = {} }: RequestOptions = {},
): Promise<HttpResult> =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        host: OAUTH_LOOPBACK_HOST,
        port,
        path,
        method,
        headers: { ...headers, host: host ?? `${OAUTH_LOOPBACK_HOST}:${port}`, connection: 'close' },
      },
      (res) => {
        const chunks: Buffer[] = [];

        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      },
    );

    req.on('error', reject);
    req.end();
  });

const createServerForTest = (timeoutMs = 5_000): OAuthLoopbackServer => {
  const server = createOAuthLoopbackServer({ port: 0, timeoutMs });

  servers.push(server);

  return server;
};

/** 대기를 시작하고, listen 직후(브라우저를 열 시점)의 실제 포트를 돌려준다 */
const begin = async (
  server: OAuthLoopbackServer,
): Promise<{ result: Promise<string | null>; port: number }> => {
  let notifyReady: (port: number) => void = () => undefined;
  const ready = new Promise<number>((resolve) => {
    notifyReady = resolve;
  });
  const result = server.waitForCallback(async () => {
    notifyReady(server.getPort() ?? 0);
  });
  const port = await ready;

  return { result, port };
};

const readState = async (promise: Promise<string | null>): Promise<string | null> =>
  Promise.race([promise, new Promise<string>((resolve) => setTimeout(() => resolve(PENDING), 30))]);

const occupyPort = async (): Promise<number> => {
  const blocker = createServer();

  blockers.push(blocker);
  await new Promise<void>((resolve) => blocker.listen(0, OAUTH_LOOPBACK_HOST, resolve));

  const address = blocker.address();

  return typeof address === 'object' && address !== null ? address.port : 0;
};

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
  await Promise.all(
    blockers.splice(0).map(async (blocker) => new Promise<void>((resolve) => blocker.close(() => resolve()))),
  );
});

describe('OAuthLoopbackServer (데스크탑 로그인 루프백 수신)', () => {
  it('기본값은 127.0.0.1:47821, 3분 시간 초과', () => {
    expect(OAUTH_LOOPBACK_HOST).toBe('127.0.0.1');
    expect(OAUTH_LOOPBACK_PORT).toBe(47821);
    expect(OAUTH_LOOPBACK_TIMEOUT_MS).toBe(3 * 60 * 1000);
  });

  it('콜백을 받으면 응답 후 서버를 닫고 콜백 URL 전체를 돌려준다', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const path = `${OAUTH_CALLBACK_PATH}?code=${SECRET_CODE}&state=${SECRET_STATE}`;
    const response = await send(port, path);

    expect(response.status).toBe(200);
    expect(await result).toBe(`http://${OAUTH_LOOPBACK_HOST}:${port}${path}`);
    expect(server.getPort()).toBeNull();
    await expect(send(port, path)).rejects.toThrow();
  });

  it('listen이 끝난 뒤에 브라우저 열기 콜백을 부르고, 127.0.0.1에만 바인드한다', async () => {
    const server = createServerForTest();
    let portWhenOpened: number | null = null;
    const result = server.waitForCallback(async () => {
      portWhenOpened = server.getPort();
    });

    await expect(readState(result)).resolves.toBe(PENDING);
    expect(portWhenOpened).not.toBeNull();
    expect(server.getHost()).toBe(OAUTH_LOOPBACK_HOST);
  });

  it('응답은 쿼리 값을 담지 않은 정적 HTML과 보안 헤더', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const response = await send(port, `${OAUTH_CALLBACK_PATH}?code=${SECRET_CODE}&state=${SECRET_STATE}`);

    await result;
    expect(response.body).toContain('로그인이 완료되었습니다. Trail Studio 앱으로 돌아가세요.');
    expect(response.body).not.toContain(SECRET_CODE);
    expect(response.body).not.toContain(SECRET_STATE);
    expect(response.body.toLowerCase()).not.toContain('<script');
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-security-policy']).toBe("default-src 'none'");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });

  it('오류 쿼리도 콜백으로 돌려주고, 응답은 실패 안내(쿼리 값 없음)로 바꾼다', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const path = `${OAUTH_CALLBACK_PATH}?error=access_denied&error_description=${SECRET_STATE}`;
    const response = await send(port, path);

    expect(response.status).toBe(200);
    expect(response.body).toContain('로그인을 완료하지 못했습니다. Trail Studio 앱으로 돌아가 다시 시도해 주세요.');
    expect(response.body).not.toContain('로그인이 완료되었습니다');
    expect(response.body).not.toContain(SECRET_STATE);
    expect(response.body).not.toContain('access_denied');
    expect(await result).toBe(`http://${OAUTH_LOOPBACK_HOST}:${port}${path}`);
  });

  it('code도 error도 없는 콜백은 대기를 끝내되 완료가 아니라 실패 안내를 보여 준다', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const path = `${OAUTH_CALLBACK_PATH}?state=${SECRET_STATE}`;
    const response = await send(port, path);

    expect(response.status).toBe(200);
    expect(response.body).toContain('로그인을 완료하지 못했습니다. Trail Studio 앱으로 돌아가 다시 시도해 주세요.');
    expect(response.body).not.toContain('로그인이 완료되었습니다');
    expect(response.body).not.toContain(SECRET_STATE);
    expect(await result).toBe(`http://${OAUTH_LOOPBACK_HOST}:${port}${path}`);
  });

  it.each([
    ['Sec-Fetch-Dest: image', { 'sec-fetch-dest': 'image' }],
    ['Sec-Fetch-Dest: empty (fetch)', { 'sec-fetch-dest': 'empty' }],
    ['Sec-Fetch-Mode: no-cors', { 'sec-fetch-mode': 'no-cors' }],
    ['Sec-Fetch-Mode: cors', { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'cors' }],
  ])('웹페이지의 하위 요청(%s)은 400이고 대기를 끝내지 않는다', async (_name, headers) => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const response = await send(port, `${OAUTH_CALLBACK_PATH}?code=a`, { headers });

    expect(response.status).toBe(400);
    await expect(readState(result)).resolves.toBe(PENDING);
  });

  it('최상위 문서 이동(Sec-Fetch-Dest: document, Mode: navigate)은 받는다', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const path = `${OAUTH_CALLBACK_PATH}?code=${SECRET_CODE}`;
    const response = await send(port, path, {
      headers: { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'cross-site' },
    });

    expect(response.status).toBe(200);
    expect(await result).toBe(`http://${OAUTH_LOOPBACK_HOST}:${port}${path}`);
  });

  it.each([
    ['다른 경로', 'GET', '/favicon.ico'],
    ['경로 접두사만 같음', 'GET', `${OAUTH_CALLBACK_PATH}/x?code=a`],
    ['GET 외 메서드', 'POST', `${OAUTH_CALLBACK_PATH}?code=a`],
    ['HEAD', 'HEAD', `${OAUTH_CALLBACK_PATH}?code=a`],
  ])('%s는 404이고 대기를 끝내지 않는다', async (_name, method, path) => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const response = await send(port, path, { method });

    expect(response.status).toBe(404);
    expect(response.body.length).toBeLessThan(32);
    await expect(readState(result)).resolves.toBe(PENDING);
  });

  it.each([['localhost:PORT'], ['evil.example'], ['127.0.0.1'], ['127.0.0.1:1']])(
    'Host 헤더가 %s이면 400 (DNS rebinding 방어)',
    async (hostTemplate) => {
      const server = createServerForTest();
      const { result, port } = await begin(server);
      const response = await send(port, `${OAUTH_CALLBACK_PATH}?code=a`, {
        host: hostTemplate.replace('PORT', String(port)),
      });

      expect(response.status).toBe(400);
      expect(response.body).not.toContain('code');
      await expect(readState(result)).resolves.toBe(PENDING);
    },
  );

  it('요청 URL이 8192자를 넘으면 400', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);
    const path = `${OAUTH_CALLBACK_PATH}?code=${'a'.repeat(8192)}`;
    const response = await send(port, path);

    expect(response.status).toBe(400);
    await expect(readState(result)).resolves.toBe(PENDING);
  });

  it('시간 안에 콜백이 오지 않으면 서버를 닫고 null', async () => {
    const server = createServerForTest(50);
    const { result, port } = await begin(server);

    expect(await result).toBeNull();
    expect(server.getPort()).toBeNull();
    await expect(send(port, `${OAUTH_CALLBACK_PATH}?code=a`)).rejects.toThrow();
  });

  it('새 시도는 이전 대기를 null로 끝내고 새 대기가 콜백을 받는다', async () => {
    const server = createServerForTest();
    const first = await begin(server);
    const second = await begin(server);

    expect(await first.result).toBeNull();
    // 서버를 재사용한다
    expect(second.port).toBe(first.port);

    const path = `${OAUTH_CALLBACK_PATH}?code=second`;

    await send(second.port, path);
    expect(await second.result).toBe(`http://${OAUTH_LOOPBACK_HOST}:${second.port}${path}`);
  });

  it('콜백을 받고 닫힌 뒤 다시 시도하면 서버를 다시 연다', async () => {
    const server = createServerForTest();
    const first = await begin(server);

    await send(first.port, `${OAUTH_CALLBACK_PATH}?code=a`);
    await first.result;

    const second = await begin(server);
    const path = `${OAUTH_CALLBACK_PATH}?code=b`;

    await send(second.port, path);
    expect(await second.result).toBe(`http://${OAUTH_LOOPBACK_HOST}:${second.port}${path}`);
  });

  it('포트를 쓸 수 없으면 한글 메시지로 reject하고 브라우저를 열지 않는다', async () => {
    const port = await occupyPort();
    const server = createOAuthLoopbackServer({ port, timeoutMs: 5_000 });
    let opened = false;

    servers.push(server);
    await expect(
      server.waitForCallback(async () => {
        opened = true;
      }),
    ).rejects.toThrow(/포트/);
    expect(opened).toBe(false);
    expect(server.getPort()).toBeNull();
  });

  it('브라우저를 열지 못하면 서버를 닫고 한글 메시지로 reject', async () => {
    const server = createServerForTest();

    await expect(
      server.waitForCallback(async () => {
        throw new Error('open failed');
      }),
    ).rejects.toThrow(/브라우저/);
    expect(server.getPort()).toBeNull();
  });

  it('close는 대기를 null로 끝내고 서버를 닫는다 (앱 종료)', async () => {
    const server = createServerForTest();
    const { result, port } = await begin(server);

    await server.close();
    expect(await result).toBeNull();
    expect(server.getPort()).toBeNull();
    await expect(send(port, `${OAUTH_CALLBACK_PATH}?code=a`)).rejects.toThrow();
  });
});
