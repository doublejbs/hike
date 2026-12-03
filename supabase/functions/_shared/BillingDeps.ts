import type { BillingErrorCode } from './BillingErrorCode.ts';
import { resolveErrorStatus } from './BillingErrorStatus.ts';
import type { BillingStorePort } from './BillingStorePort.ts';
import type { TossApiClient } from './TossApiClient.ts';

/** 로그에 남길 수 있는 값: 오류 코드(토스 code·DB SQLSTATE 등)와 결제 행 id(payments.id)뿐 */
export interface BillingLogFields {
  code?: string;
  paymentId?: string;
}

/**
 * 결제 처리 로그. 이벤트 이름과 BillingLogFields만 남긴다.
 * 비밀 값·빌링키·authKey·customerKey·사용자 ID·주문번호·토스 message는 넘기지 않는다.
 */
export type BillingLog = (event: string, fields?: BillingLogFields) => void;

/** 결제 핸들러 의존성 (런타임 중립 — Deno 진입점·vitest가 조립한다) */
export interface BillingDeps {
  store: BillingStorePort;
  toss: TossApiClient;
  /** TOSS_SECRET_KEY가 설정됐는지 */
  isTossConfigured: boolean;
  /** 현재 시각 (epoch ms) */
  now: () => number;
  /** 새 customerKey용 UUID */
  createUuid: () => string;
  log: BillingLog;
}

/** 핸들러 결과: HTTP 상태와 JSON 본문 */
export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export const respondOk = (body: Record<string, unknown> = { ok: true }): HandlerResult => ({ status: 200, body });

export const respondError = (code: BillingErrorCode): HandlerResult => ({
  status: resolveErrorStatus(code),
  body: { code },
});
