import { isRecord } from './TypeGuard.ts';

/** 결제 Edge Function 설정 (Supabase 함수 비밀·주입 환경 변수). 값은 로그·응답·오류에 넣지 않는다 */
export interface BillingEnv {
  /** SUPABASE_URL (Supabase가 주입) */
  supabaseUrl: string;
  /** service_role 권한 키: SUPABASE_SECRET_KEYS(새 키 체계, JSON)의 default, 없으면 SUPABASE_SERVICE_ROLE_KEY(기존 키) */
  serviceKey: string;
  /** TOSS_SECRET_KEY (test_sk_·live_sk_) */
  tossSecretKey: string;
  /** TOSS_WEBHOOK_SECURITY_KEY */
  webhookSecurityKey: string;
  /** BILLING_CRON_SECRET */
  cronSecret: string;
  /** ALLOWED_ORIGINS (CORS 허용 origin 쉼표 목록) */
  allowedOrigins: string;
}

/** 환경 변수 읽기 (Deno.env.get 모양) */
export type EnvReader = (name: string) => string | undefined;

/** SUPABASE_SECRET_KEYS에서 고르는 키 이름 (Supabase 문서 예시의 기본 이름) */
const DEFAULT_SECRET_KEY_NAME = 'default';

const readTrimmed = (read: EnvReader, name: string): string => (read(name) ?? '').trim();

/**
 * service_role 권한 키. Supabase 문서: 새 키 체계에서는 SUPABASE_SECRET_KEYS가 `{ "<키 이름>": "sb_secret_..." }` JSON으로
 * 주입되고, 기존 SUPABASE_SERVICE_ROLE_KEY도 계속 주입된다. default 이름을 먼저, 없으면 첫 문자열 값을, 그것도 없거나
 * JSON이 아니면 SUPABASE_SERVICE_ROLE_KEY를 쓴다. 아무것도 없으면 빈 문자열.
 */
export const resolveServiceKey = (read: EnvReader): string => {
  const secretKeysJson = readTrimmed(read, 'SUPABASE_SECRET_KEYS');

  if (secretKeysJson !== '') {
    let parsed: unknown;

    try {
      parsed = JSON.parse(secretKeysJson);
    } catch {
      parsed = null;
    }

    if (isRecord(parsed)) {
      const preferred = parsed[DEFAULT_SECRET_KEY_NAME];

      if (typeof preferred === 'string' && preferred.trim() !== '') {
        return preferred.trim();
      }

      const first = Object.values(parsed).find((value) => typeof value === 'string' && value.trim() !== '');

      if (typeof first === 'string') {
        return first.trim();
      }
    }
  }

  return readTrimmed(read, 'SUPABASE_SERVICE_ROLE_KEY');
};

/** 환경 변수에서 설정을 읽는다 (없는 값은 빈 문자열 — 쓰는 쪽이 NOT_CONFIGURED·401로 처리) */
export const readBillingEnv = (read: EnvReader): BillingEnv => ({
  supabaseUrl: readTrimmed(read, 'SUPABASE_URL'),
  serviceKey: resolveServiceKey(read),
  tossSecretKey: readTrimmed(read, 'TOSS_SECRET_KEY'),
  webhookSecurityKey: readTrimmed(read, 'TOSS_WEBHOOK_SECURITY_KEY'),
  cronSecret: readTrimmed(read, 'BILLING_CRON_SECRET'),
  allowedOrigins: readTrimmed(read, 'ALLOWED_ORIGINS'),
});
