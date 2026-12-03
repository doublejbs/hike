// Deno(Supabase Edge Runtime) 전용 조립 파일: 원격 import(npm:)와 Deno 전역은 이 파일과 진입점(<이름>/index.ts)에만 둔다.
// 처리 로직은 모두 런타임 중립 모듈(BillingFunctionFactory 이하)에 있고 vitest로 검사한다.
// 타입 검사(tsc)는 tsconfig.functions.json의 paths(npm:@supabase/supabase-js@2 → node_modules)와 DenoGlobal.d.ts로 한다.
import { createClient } from 'npm:@supabase/supabase-js@2';
import type { BillingLog } from './BillingDeps.ts';
import { readBillingEnv } from './BillingEnv.ts';
import { createBillingFunctionHandler } from './BillingFunctionFactory.ts';
import type { BillingRuntime } from './BillingFunctionFactory.ts';
import type { BillingFunctionName } from './BillingFunctionName.ts';
import type { RpcFn } from './SupabaseBillingStore.ts';

/** 로그는 함수 이름·이벤트·코드·결제 행 id만 JSON 한 줄로 남긴다 (값·사용자 정보 없음) */
const createLog =
  (name: BillingFunctionName): BillingLog =>
  (event, fields = {}) => {
    const { code, paymentId } = fields;

    console.warn(
      JSON.stringify({
        fn: name,
        event,
        ...(code === undefined ? {} : { code }),
        ...(paymentId === undefined ? {} : { paymentId }),
      }),
    );
  };

/** service_role 클라이언트 조립. SUPABASE_URL·서비스 키가 없으면 rpc·검증기 없음(→ 503 NOT_CONFIGURED) */
const createRuntime = (name: BillingFunctionName, supabaseUrl: string, serviceKey: string): BillingRuntime => {
  const log = createLog(name);
  const base = {
    fetchFn: (input: string, init?: RequestInit) => fetch(input, init),
    now: () => Date.now(),
    createUuid: () => crypto.randomUUID(),
    log,
  };

  if (supabaseUrl === '' || serviceKey === '') {
    return { ...base, rpc: null, verifyAccessToken: null };
  }

  const client = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const rpc: RpcFn = async (fnName, args) => {
    const { data, error } = await client.rpc(fnName, args);

    return { data, error: error === null ? null : { code: error.code } };
  };

  // 사용자 JWT를 Auth 서버에 보내 검증한다 (서명·만료·폐기된 세션 포함). 실패 사유는 기록하지 않는다
  const verifyAccessToken = async (accessToken: string): Promise<string | null> => {
    const { data, error } = await client.auth.getUser(accessToken);

    return error === null && data.user !== null ? data.user.id : null;
  };

  return { ...base, rpc, verifyAccessToken };
};

/** 함수 하나를 띄운다: 환경 읽기 → 포트의 Supabase 구현 조립 → Deno.serve */
export const startBillingFunction = (name: BillingFunctionName): void => {
  const env = readBillingEnv((key) => Deno.env.get(key));
  const runtime = createRuntime(name, env.supabaseUrl, env.serviceKey);

  Deno.serve(createBillingFunctionHandler(name, env, runtime));
};
