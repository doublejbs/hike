import { getCloudClient } from './CloudClient';
import { CLOUD_CONFIG_RESULT } from './CloudEnv';
import { PlanShareRepository } from './PlanShareRepository';
import { createSupabaseGateway } from './SupabaseGateway';

let repositoryPromise: Promise<PlanShareRepository> | null = null;

/**
 * 앱의 계획 공유 저장소 (F31): 계정과 같은 Supabase 클라이언트를 쓴다 — 로그인하지 않았으면 anon 키로(링크 열기만 허용),
 * 로그인했으면 세션 토큰으로 부른다. 서버 설정이 없으면 null. 클라이언트 청크를 불러오지 못하면 다음 호출에서 다시 만든다.
 */
export const getPlanShareRepository = async (): Promise<PlanShareRepository | null> => {
  if (!CLOUD_CONFIG_RESULT.ok) {
    return null;
  }

  repositoryPromise ??= getCloudClient().then(
    (client) => new PlanShareRepository(createSupabaseGateway(client)),
  );

  try {
    return await repositoryPromise;
  } catch (error) {
    repositoryPromise = null;
    throw error;
  }
};
