import { BillingErrorCode } from './BillingErrorCode.ts';
import type { BillingLog, HandlerResult } from './BillingDeps.ts';
import { respondError } from './BillingDeps.ts';
import { BillingStoreError } from './BillingStoreError.ts';
import { MAX_BODY_BYTES, readJsonBody, resolveCorsOrigin } from './BillingRequestValidator.ts';
import { isEqualConstantTime } from './SecretCompare.ts';

/** supabase-js `functions.invoke`가 보내는 요청 헤더 */
export const CORS_ALLOWED_HEADERS = 'authorization, x-client-info, apikey, content-type';
const CORS_ALLOWED_METHODS = 'POST, OPTIONS';
/** preflight 결과 캐시 (초) */
const CORS_MAX_AGE_SECONDS = '600';

/** 크론 비밀 헤더 */
const CRON_SECRET_HEADER = 'x-cron-secret';
/** Standard Webhooks 헤더 (포트원 V2 웹훅) */
const WEBHOOK_ID_HEADER = 'webhook-id';
const WEBHOOK_TIMESTAMP_HEADER = 'webhook-timestamp';
const WEBHOOK_SIGNATURE_HEADER = 'webhook-signature';
/** 웹훅 본문 크기 상한 (포트원 이벤트 본문은 수백 바이트) */
const MAX_WEBHOOK_BODY_BYTES = 65536;
const BEARER_PATTERN = /^Bearer[ ]+([^\s]+)$/i;
const MAX_TOKEN_LENGTH = 8192;
const HTTP_NO_CONTENT = 204;
const HTTP_FORBIDDEN = 403;
const HTTP_METHOD_NOT_ALLOWED = 405;
const POST_METHOD = 'POST';
const OPTIONS_METHOD = 'OPTIONS';

/** 검증된 JWT의 사용자 ID, 검증 실패면 null (진입점이 supabase-js auth.getUser로 구현) */
export type AccessTokenVerifier = (accessToken: string) => Promise<string | null>;

/** 로그인 사용자 요청 처리 (userId는 서버가 검증한 JWT에서만 온다) */
export type UserAction = (userId: string, body: Record<string, unknown>) => Promise<HandlerResult>;

export type RequestHandler = (request: Request) => Promise<Response>;

const UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const buildJsonResponse = (result: HandlerResult, extraHeaders: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });

const buildCorsHeaders = (origin: string | null): Record<string, string> => {
  const headers: Record<string, string> = { Vary: 'Origin' };

  if (origin !== null) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = CORS_ALLOWED_METHODS;
    headers['Access-Control-Allow-Headers'] = CORS_ALLOWED_HEADERS;
    headers['Access-Control-Max-Age'] = CORS_MAX_AGE_SECONDS;
  }

  return headers;
};

/** `Authorization: Bearer <토큰>`의 토큰. 없거나 형식이 다르면 null */
export const readBearerToken = (header: string | null): string | null => {
  if (header === null || header.length > MAX_TOKEN_LENGTH) {
    return null;
  }

  const match = BEARER_PATTERN.exec(header.trim());

  return match?.[1] ?? null;
};

/**
 * 본문을 maxBytes까지만 읽는다. Content-Length가 크거나 실제로 넘으면(스트림 중간에 끊음) null, UTF-8이 아니어도 null.
 * 본문이 없으면 빈 문자열.
 */
export const readBoundedText = async (request: Request, maxBytes: number): Promise<string | null> => {
  const declared = request.headers.get('content-length');

  if (declared !== null && !(Number(declared) <= maxBytes)) {
    return null;
  }

  if (request.body === null) {
    return '';
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    total += value.byteLength;

    if (total > maxBytes) {
      await reader.cancel();

      return null;
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

/** 처리 중 예외: DB 오류면 SQLSTATE만, 그 밖은 이름만 기록하고 500 UNKNOWN (메시지는 값이 섞일 수 있어 버린다) */
const handleUnexpected = (log: BillingLog, error: unknown): HandlerResult => {
  log('unexpected_error', { code: error instanceof BillingStoreError ? error.code : 'UNKNOWN' });

  return respondError(BillingErrorCode.UNKNOWN);
};

export interface UserFunctionOptions {
  /** ALLOWED_ORIGINS (쉼표 목록) */
  allowedOrigins: string;
  /** null이면 서버 설정(SUPABASE_URL·서비스 키)이 없다 → 503 NOT_CONFIGURED */
  verifyAccessToken: AccessTokenVerifier | null;
  action: UserAction | null;
  log: BillingLog;
}

/**
 * billing-prepare·confirm·cancel·resume 공용 HTTP 처리.
 * - CORS: Origin이 ALLOWED_ORIGINS에 있을 때만 허용 헤더를 붙인다. Origin이 있는데 허용 목록에 없으면 403(OPTIONS 포함).
 *   Origin이 없는 요청(브라우저 밖)은 CORS 헤더 없이 처리한다 — 인증은 아래 JWT 검증이 맡는다.
 * - POST만 받는다(405). Authorization Bearer 토큰 필수(401). 본문은 4 KB 이하 JSON 객체(빈 본문은 `{}`로 본다).
 * - 사용자 ID는 서버가 검증한 JWT에서만 얻는다 (본문의 사용자 ID는 쓰지 않는다).
 */
export const createUserFunctionHandler = (options: UserFunctionOptions): RequestHandler => async (request) => {
  const requestOrigin = request.headers.get('origin');
  const corsOrigin = resolveCorsOrigin(requestOrigin, options.allowedOrigins);
  const corsHeaders = buildCorsHeaders(corsOrigin);
  const respond = (result: HandlerResult): Response => buildJsonResponse(result, corsHeaders);

  if (requestOrigin !== null && corsOrigin === null) {
    return request.method === OPTIONS_METHOD
      ? new Response(null, { status: HTTP_FORBIDDEN, headers: { Vary: 'Origin' } })
      : buildJsonResponse({ status: HTTP_FORBIDDEN, body: { code: BillingErrorCode.UNAUTHORIZED } }, corsHeaders);
  }

  if (request.method === OPTIONS_METHOD) {
    return new Response(null, { status: HTTP_NO_CONTENT, headers: corsHeaders });
  }

  if (request.method !== POST_METHOD) {
    return respond({ status: HTTP_METHOD_NOT_ALLOWED, body: { code: BillingErrorCode.INVALID_REQUEST } });
  }

  if (options.verifyAccessToken === null || options.action === null) {
    return respond(respondError(BillingErrorCode.NOT_CONFIGURED));
  }

  const accessToken = readBearerToken(request.headers.get('authorization'));

  if (accessToken === null) {
    return respond(respondError(BillingErrorCode.UNAUTHORIZED));
  }

  try {
    const text = await readBoundedText(request, MAX_BODY_BYTES);

    if (text === null) {
      return respond(respondError(BillingErrorCode.INVALID_REQUEST));
    }

    const body = readJsonBody(text.trim() === '' ? '{}' : text);

    if (!body.ok) {
      return respond(respondError(body.code));
    }

    const userId = await options.verifyAccessToken(accessToken);

    if (userId === null || !UUID_PATTERN.test(userId)) {
      return respond(respondError(BillingErrorCode.UNAUTHORIZED));
    }

    return respond(await options.action(userId, body.value));
  } catch (error) {
    return respond(handleUnexpected(options.log, error));
  }
};

export interface CronFunctionOptions {
  /** BILLING_CRON_SECRET — 비어 있으면 모든 요청을 거부한다 */
  cronSecret: string;
  /** null이면 서버 설정이 없다 → 503 */
  run: (() => Promise<HandlerResult>) | null;
  log: BillingLog;
}

/** billing-renew: POST + `x-cron-secret`이 비밀과 같을 때만(상수 시간 비교). CORS 없음 */
export const createCronFunctionHandler = (options: CronFunctionOptions): RequestHandler => async (request) => {
  if (request.method !== POST_METHOD) {
    return buildJsonResponse({ status: HTTP_METHOD_NOT_ALLOWED, body: { code: BillingErrorCode.INVALID_REQUEST } });
  }

  const provided = request.headers.get(CRON_SECRET_HEADER);

  if (options.cronSecret === '' || provided === null || !isEqualConstantTime(options.cronSecret, provided)) {
    return buildJsonResponse(respondError(BillingErrorCode.UNAUTHORIZED));
  }

  if (options.run === null) {
    return buildJsonResponse(respondError(BillingErrorCode.NOT_CONFIGURED));
  }

  try {
    return buildJsonResponse(await options.run());
  } catch (error) {
    return buildJsonResponse(handleUnexpected(options.log, error));
  }
};

/** 웹훅 원문과 헤더 (서명 검증은 원문 문자열로 한다) */
export interface WebhookRequest {
  payload: string;
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
}

export interface WebhookFunctionOptions {
  /** null이면 서버 설정이 없다 → 503 (포트원이 다시 보낸다) */
  handle: ((input: WebhookRequest) => Promise<HandlerResult>) | null;
  log: BillingLog;
}

/** billing-webhook: POST만, 본문 64 KB 이하 원문을 그대로 넘긴다. CORS 없음 */
export const createWebhookFunctionHandler = (options: WebhookFunctionOptions): RequestHandler => async (request) => {
  if (request.method !== POST_METHOD) {
    return buildJsonResponse({ status: HTTP_METHOD_NOT_ALLOWED, body: { code: BillingErrorCode.INVALID_REQUEST } });
  }

  if (options.handle === null) {
    return buildJsonResponse(respondError(BillingErrorCode.NOT_CONFIGURED));
  }

  try {
    const payload = await readBoundedText(request, MAX_WEBHOOK_BODY_BYTES);

    if (payload === null) {
      return buildJsonResponse(respondError(BillingErrorCode.INVALID_REQUEST));
    }

    return buildJsonResponse(
      await options.handle({
        payload,
        webhookId: request.headers.get(WEBHOOK_ID_HEADER),
        webhookTimestamp: request.headers.get(WEBHOOK_TIMESTAMP_HEADER),
        webhookSignature: request.headers.get(WEBHOOK_SIGNATURE_HEADER),
      }),
    );
  } catch (error) {
    return buildJsonResponse(handleUnexpected(options.log, error));
  }
};
