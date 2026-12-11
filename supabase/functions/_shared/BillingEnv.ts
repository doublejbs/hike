import { isRecord } from './TypeGuard.ts';

/** 결제 Edge Function 설정 (Supabase 함수 비밀·주입 환경 변수). 값은 로그·응답·오류에 넣지 않는다 */
export interface BillingEnv {
  /** SUPABASE_URL (Supabase가 주입) */
  supabaseUrl: string;
  /** service_role 권한 키: SUPABASE_SECRET_KEYS(새 키 체계, JSON)의 default, 없으면 SUPABASE_SERVICE_ROLE_KEY(기존 키) */
  serviceKey: string;
  /** PORTONE_API_SECRET (포트원 V2 API Secret) */
  portOneApiSecret: string;
  /** PORTONE_STORE_ID (store-<uuid>) */
  portOneStoreId: string;
  /**
   * PORTONE_ALLOW_TEST_CHANNEL이 정확히 `true`일 때만 true (기본 false). 테스트 채널 빌링키·결제를 실결제처럼 받는다 —
   * 테스트 단계에서만 켜고 실결제 전환 전에 반드시 지운다 (옛 번들에 테스트 채널 키가 공개돼 있다)
   */
  portOneAllowTestChannel: boolean;
  /** PORTONE_WEBHOOK_SECRET (whsec_<base64> 또는 <base64>) */
  webhookSecret: string;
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

/** 테스트 채널 허용 값 (이 문자열과 정확히 같을 때만 켠다) */
const ALLOW_TEST_CHANNEL_VALUE = 'true';

/** 환경 변수에서 설정을 읽는다 (없는 값은 빈 문자열 — 쓰는 쪽이 NOT_CONFIGURED·401로 처리) */
export const readBillingEnv = (read: EnvReader): BillingEnv => ({
  supabaseUrl: readTrimmed(read, 'SUPABASE_URL'),
  serviceKey: resolveServiceKey(read),
  portOneApiSecret: readTrimmed(read, 'PORTONE_API_SECRET'),
  portOneStoreId: readTrimmed(read, 'PORTONE_STORE_ID'),
  portOneAllowTestChannel: read('PORTONE_ALLOW_TEST_CHANNEL') === ALLOW_TEST_CHANNEL_VALUE,
  webhookSecret: readTrimmed(read, 'PORTONE_WEBHOOK_SECRET'),
  cronSecret: readTrimmed(read, 'BILLING_CRON_SECRET'),
  allowedOrigins: readTrimmed(read, 'ALLOWED_ORIGINS'),
});
