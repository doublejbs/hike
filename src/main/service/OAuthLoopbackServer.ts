import { createServer } from 'node:http';
import type { IncomingMessage, OutgoingHttpHeaders, Server, ServerResponse } from 'node:http';
import {
  OAUTH_CALLBACK_PATH,
  OAUTH_LOOPBACK_HOST,
  OAUTH_LOOPBACK_PORT,
  parseOAuthCallback,
} from '@shared/cloud/OAuthCallback';
import { OAuthCallbackKind } from '@shared/cloud/OAuthCallbackKind';

/** 로그인 콜백 대기 시간 (ms) */
export const OAUTH_LOOPBACK_TIMEOUT_MS = 3 * 60 * 1000;
/** 요청 URL(경로 + 쿼리) 길이 상한 */
const MAX_REQUEST_URL_LENGTH = 8192;
const CALLBACK_METHOD = 'GET';
const ADDRESS_IN_USE_CODE = 'EADDRINUSE';
/** 브라우저에 보여줄 정적 완료 페이지. 스크립트가 없고, 콜백의 쿼리 값을 절대 넣지 않는다 */
const toStaticHtml = (message: string): string =>
  '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Trail Studio 로그인</title></head>' +
  `<body><p>${message}</p></body></html>`;
const SUCCESS_HTML = toStaticHtml('로그인이 완료되었습니다. Trail Studio 앱으로 돌아가세요.');
/** 콜백에 오류 쿼리가 있거나 code도 error도 없을 때 (쿼리 값은 넣지 않는다) */
const FAILURE_HTML = toStaticHtml('로그인을 완료하지 못했습니다. Trail Studio 앱으로 돌아가 다시 시도해 주세요.');
/** 최상위 문서 이동만 받는다 (웹페이지의 img·fetch 등 하위 요청으로 수신을 소모시키는 방해 방지) */
const DOCUMENT_DESTINATION = 'document';
const NAVIGATE_MODE = 'navigate';
const COMMON_HEADERS: OutgoingHttpHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  Connection: 'close',
};
const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';
const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
const STATUS_OK = 200;
const STATUS_BAD_REQUEST = 400;
const STATUS_NOT_FOUND = 404;

export interface OAuthLoopbackOptions {
  /** 바인드할 포트. 기본 47821, 테스트는 0(임의 포트) */
  port?: number;
  /** 콜백 대기 시간 (ms). 기본 3분 */
  timeoutMs?: number;
}

export interface OAuthLoopbackServer {
  /**
   * 이전 대기를 null로 끝내고, 127.0.0.1에서 듣기 시작(열려 있으면 재사용)한 뒤 handleListening(브라우저 열기)을 부른다.
   * 콜백을 한 번 받으면 서버를 닫고 콜백 URL 전체를, 시간 초과·취소 시 null을 resolve 한다.
   * listen 실패·handleListening 실패는 한글 메시지로 reject 한다.
   */
  waitForCallback: (handleListening: () => Promise<void>) => Promise<string | null>;
  /** 듣고 있는 포트 (닫혀 있으면 null) */
  getPort: () => number | null;
  /** 바인드 호스트 (항상 127.0.0.1) */
  getHost: () => string;
  /** 대기를 null로 끝내고 서버를 닫는다 (앱 종료) */
  close: () => Promise<void>;
}

interface PendingCallback {
  resolve: (url: string | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

const toListenError = (error: unknown, port: number): Error => {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;

  if (code === ADDRESS_IN_USE_CODE) {
    return new Error(
      `로그인 응답을 받을 포트(${port})를 다른 프로그램이 쓰고 있습니다. 그 프로그램을 종료한 뒤 다시 시도하세요.`,
      { cause: error },
    );
  }

  return new Error(`로그인 응답을 받을 포트(${port})를 열지 못했습니다. 잠시 후 다시 시도하세요.`, {
    cause: error,
  });
};

const respond = (res: ServerResponse, status: number, contentType: string, body: string): void => {
  res.writeHead(status, { ...COMMON_HEADERS, 'Content-Type': contentType });
  res.end(body);
};

const respondPlain = (res: ServerResponse, status: number, body: string): void => {
  respond(res, status, TEXT_CONTENT_TYPE, body);
};

/**
 * 브라우저가 보낸 Fetch Metadata가 최상위 문서 이동이 아니면 true (헤더가 없으면 허용 — 오래된 브라우저).
 * Sec-Fetch-* 헤더는 페이지 스크립트가 바꿀 수 없다.
 */
const isSubresourceRequest = (req: IncomingMessage): boolean => {
  const destination = req.headers['sec-fetch-dest'];
  const mode = req.headers['sec-fetch-mode'];

  return (
    (destination !== undefined && destination !== DOCUMENT_DESTINATION) ||
    (mode !== undefined && mode !== NAVIGATE_MODE)
  );
};

/**
 * 데스크탑 OAuth 루프백 수신 서버. 로그인 시도 동안만 127.0.0.1에 바인드하고 `GET /auth/callback` 하나만 처리한다.
 * 콜백 URL·code는 로그에 남기지 않는다.
 */
export const createOAuthLoopbackServer = ({
  port = OAUTH_LOOPBACK_PORT,
  timeoutMs = OAUTH_LOOPBACK_TIMEOUT_MS,
}: OAuthLoopbackOptions = {}): OAuthLoopbackServer => {
  let server: Server | null = null;
  let listening: Promise<void> | null = null;
  let closing: Promise<void> = Promise.resolve();
  let boundPort: number | null = null;
  let pending: PendingCallback | null = null;
  let attemptSequence = 0;

  const settlePending = (url: string | null): void => {
    const current = pending;

    if (current === null) {
      return;
    }

    pending = null;
    clearTimeout(current.timer);
    current.resolve(url);
  };

  const closeServer = async (): Promise<void> => {
    const current = server;

    server = null;
    listening = null;
    boundPort = null;

    if (current === null) {
      return;
    }

    closing = new Promise<void>((resolve) => {
      current.close(() => resolve());
      current.closeIdleConnections();
    });
    await closing;
  };

  const handleRequest = (req: IncomingMessage, res: ServerResponse): void => {
    const requestUrl = req.url ?? '';

    // 절대 형식(absolute-form) 요청 대상은 받지 않는다
    if (requestUrl.length > MAX_REQUEST_URL_LENGTH || !requestUrl.startsWith('/')) {
      respondPlain(res, STATUS_BAD_REQUEST, 'Bad Request');

      return;
    }

    // DNS rebinding 방어: 정확히 이 서버의 루프백 주소로 온 요청만
    if (boundPort === null || req.headers.host !== `${OAUTH_LOOPBACK_HOST}:${boundPort}`) {
      respondPlain(res, STATUS_BAD_REQUEST, 'Bad Request');

      return;
    }

    if (isSubresourceRequest(req)) {
      respondPlain(res, STATUS_BAD_REQUEST, 'Bad Request');

      return;
    }

    const pathname = requestUrl.split('?', 1)[0];

    if (req.method !== CALLBACK_METHOD || pathname !== OAUTH_CALLBACK_PATH || pending === null) {
      respondPlain(res, STATUS_NOT_FOUND, 'Not Found');

      return;
    }

    const callbackUrl = `http://${OAUTH_LOOPBACK_HOST}:${boundPort}${requestUrl}`;
    // 완료 안내는 교환할 code가 있을 때만 (error·빈 콜백은 renderer가 한글 오류로 바꾼다)
    const hasCode = parseOAuthCallback(callbackUrl).kind === OAuthCallbackKind.CODE;

    respond(res, STATUS_OK, HTML_CONTENT_TYPE, hasCode ? SUCCESS_HTML : FAILURE_HTML);
    settlePending(callbackUrl);
    void closeServer();
  };

  const listenServer = async (created: Server): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const handleListenError = (error: Error): void => {
        reject(toListenError(error, port));
      };

      created.once('error', handleListenError);
      created.listen(port, OAUTH_LOOPBACK_HOST, () => {
        created.off('error', handleListenError);
        // 듣기 시작한 뒤의 소켓 오류로 프로세스가 죽지 않게 한다
        created.on('error', () => undefined);

        const address = created.address();

        boundPort = typeof address === 'object' && address !== null ? address.port : port;
        resolve();
      });
    });

  const ensureListening = async (): Promise<void> => {
    await closing;

    if (listening === null) {
      const created = createServer(handleRequest);

      server = created;
      listening = listenServer(created).catch((error: unknown) => {
        if (server === created) {
          server = null;
          listening = null;
          boundPort = null;
        }

        throw error;
      });
    }

    await listening;
  };

  const waitForCallback = async (handleListening: () => Promise<void>): Promise<string | null> => {
    attemptSequence += 1;

    const attempt = attemptSequence;

    // 새 시도는 이전 대기를 취소한다 (서버는 재사용)
    settlePending(null);
    await ensureListening();

    // listen을 기다리는 동안 더 새로운 시도가 시작됐다
    if (attempt !== attemptSequence) {
      return null;
    }

    const result = new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        if (pending?.timer !== timer) {
          return;
        }

        settlePending(null);
        void closeServer();
      }, timeoutMs);

      pending = { resolve, timer };
    });

    try {
      await handleListening();
    } catch (error) {
      if (attempt === attemptSequence) {
        settlePending(null);
        await closeServer();
      }

      throw new Error('로그인 페이지를 브라우저로 열지 못했습니다.', { cause: error });
    }

    return result;
  };

  const close = async (): Promise<void> => {
    attemptSequence += 1;
    settlePending(null);
    server?.closeAllConnections();
    await closeServer();
  };

  return {
    waitForCallback,
    getPort: () => boundPort,
    getHost: () => OAUTH_LOOPBACK_HOST,
    close,
  };
};
