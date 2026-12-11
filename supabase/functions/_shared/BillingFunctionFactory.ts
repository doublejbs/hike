import { BillingFunctionName } from './BillingFunctionName.ts';
import type { BillingDeps, BillingLog, HandlerResult } from './BillingDeps.ts';
import type { BillingEnv } from './BillingEnv.ts';
import { deleteAccount } from './AccountDeletion.ts';
import { confirmBilling } from './BillingConfirmSteps.ts';
import { cancelBilling, handlePaymentWebhook, prepareBilling, resumeBilling } from './BillingHandlers.ts';
import {
  createCronFunctionHandler,
  createUserFunctionHandler,
  createWebhookFunctionHandler,
} from './BillingHttp.ts';
import type { AccessTokenVerifier, RequestHandler, UserAction } from './BillingHttp.ts';
import { runRenewal } from './BillingRenewalJob.ts';
import { createSupabaseBillingStore } from './SupabaseBillingStore.ts';
import type { RpcFn } from './SupabaseBillingStore.ts';
import { createPortOneApiClient } from './PortOneApiClient.ts';
import type { FetchFn } from './PortOneApiClient.ts';

/** 진입점이 주입하는 런타임 의존성 */
export interface BillingRuntime {
  /** service_role 클라이언트의 rpc. 서버 설정(SUPABASE_URL·서비스 키)이 없으면 null */
  rpc: RpcFn | null;
  /** JWT 검증 (auth.getUser). 서버 설정이 없으면 null */
  verifyAccessToken: AccessTokenVerifier | null;
  fetchFn: FetchFn;
  now: () => number;
  createUuid: () => string;
  log: BillingLog;
}

type UserHandler = (deps: BillingDeps, userId: string, body: Record<string, unknown>) => Promise<HandlerResult>;

const USER_HANDLERS: Partial<Record<BillingFunctionName, UserHandler>> = {
  [BillingFunctionName.PREPARE]: prepareBilling,
  [BillingFunctionName.CONFIRM]: confirmBilling,
  [BillingFunctionName.CANCEL]: (deps, userId) => cancelBilling(deps, userId),
  [BillingFunctionName.RESUME]: (deps, userId) => resumeBilling(deps, userId),
  [BillingFunctionName.ACCOUNT_DELETE]: (deps, userId) => deleteAccount(deps, userId),
};

/** 함수 이름에 맞는 요청 처리기를 조립한다 (런타임 중립 — Deno 진입점·vitest 공용) */
export const createBillingFunctionHandler = (
  name: BillingFunctionName,
  env: BillingEnv,
  runtime: BillingRuntime,
): RequestHandler => {
  const deps: BillingDeps | null =
    runtime.rpc === null
      ? null
      : {
          store: createSupabaseBillingStore(runtime.rpc),
          payments: createPortOneApiClient({
            apiSecret: env.portOneApiSecret,
            storeId: env.portOneStoreId,
            fetchFn: runtime.fetchFn,
            allowTestChannel: env.portOneAllowTestChannel,
          }),
          isProviderConfigured: env.portOneApiSecret !== '' && env.portOneStoreId !== '',
          now: runtime.now,
          createUuid: runtime.createUuid,
          log: runtime.log,
        };

  if (name === BillingFunctionName.RENEW) {
    return createCronFunctionHandler({
      cronSecret: env.cronSecret,
      run: deps === null ? null : () => runRenewal(deps),
      log: runtime.log,
    });
  }

  if (name === BillingFunctionName.WEBHOOK) {
    return createWebhookFunctionHandler({
      handle:
        deps === null
          ? null
          : (input) => handlePaymentWebhook(deps, { ...input, secret: env.webhookSecret }),
      log: runtime.log,
    });
  }

  const handler = USER_HANDLERS[name];
  const action: UserAction | null =
    deps === null || handler === undefined ? null : (userId, body) => handler(deps, userId, body);

  return createUserFunctionHandler({
    allowedOrigins: env.allowedOrigins,
    verifyAccessToken: runtime.verifyAccessToken,
    action,
    log: runtime.log,
  });
};
