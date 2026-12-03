import type { SupabaseClient } from '@supabase/supabase-js';
import type { CloudConfig } from '@shared/cloud/CloudConfig';
import { buildAuthStorageKey } from './AuthSessionStorage';
import { CLOUD_CONFIG_RESULT } from './CloudEnv';

const MISSING_CONFIG_MESSAGE = '서버 설정이 없어 연결할 수 없습니다.';

let clientPromise: Promise<SupabaseClient> | null = null;

/**
 * supabase-js는 처음 필요할 때 별도 청크로 불러온다(지도 번들과 분리).
 * PKCE 흐름, 세션은 supabase-js가 localStorage에 보관·자동 갱신한다.
 * 저장 키는 supabase-js 기본값과 같은 값을 명시한다 — 로그아웃이 실패했을 때 그 키의 항목을 직접 지울 수 있게.
 * 웹 콜백은 AuthService가 직접 처리하므로 URL 자동 감지는 끈다. Realtime은 쓰지 않는다(채널을 만들지 않으면 소켓을 열지 않는다).
 */
const createCloudClient = async (config: CloudConfig): Promise<SupabaseClient> => {
  const { createClient } = await import('@supabase/supabase-js');

  return createClient(config.origin, config.anonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: buildAuthStorageKey(config.origin),
    },
  });
};

/** 설정이 유효할 때 한 번만 만든 클라이언트 */
export const getCloudClient = async (): Promise<SupabaseClient> => {
  if (!CLOUD_CONFIG_RESULT.ok) {
    throw new Error(MISSING_CONFIG_MESSAGE);
  }

  clientPromise ??= createCloudClient(CLOUD_CONFIG_RESULT.config);

  try {
    return await clientPromise;
  } catch (error) {
    // 청크 로드 실패 등은 다음 시도에서 다시 만든다
    clientPromise = null;
    throw error;
  }
};
