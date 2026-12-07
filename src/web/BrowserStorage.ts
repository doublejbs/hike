import type { CachePort } from '@shared/port/CachePort';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { IndexedDbCache } from './IndexedDbCache';
import { createAppDatabaseConnection } from './IndexedDbConnection';
import { IndexedDbPlanRepository } from './IndexedDbPlanRepository';
import { MemoryCache } from './MemoryCache';
import { MemoryPlanRepository } from './MemoryPlanRepository';

/** 이 시간 안에 IndexedDB가 열리지 않으면(이벤트가 오지 않는 환경·blocked) 메모리 저장소로 시작한다 (ms) */
export const DATABASE_OPEN_TIMEOUT_MS = 3_000;

/** 조회 캐시와 로컬 계획 저장소 (웹·모바일 공용) */
export interface BrowserStorage {
  cache: CachePort;
  plans: PlanRepository;
}

/**
 * IndexedDB(계획·캐시 공용 연결)를 열어 보고, 시간 안에 열리지 않거나 쓸 수 없으면 메모리 저장소로 대체한다.
 * 대체할 때 fallbackWarning(플랫폼별 한글 안내)을 콘솔에 남긴다.
 */
export const openBrowserStorage = async (fallbackWarning: string): Promise<BrowserStorage> => {
  const connection = createAppDatabaseConnection(DATABASE_OPEN_TIMEOUT_MS);

  try {
    await connection.getDatabase();
  } catch {
    console.warn(fallbackWarning);

    return { cache: new MemoryCache(), plans: new MemoryPlanRepository() };
  }

  const cache = new IndexedDbCache(connection);

  // 시작을 늦추지 않도록 기다리지 않는다 (같은 스토어의 이후 트랜잭션은 IndexedDB가 순서대로 처리한다)
  void cache.removeExpired();

  return { cache, plans: new IndexedDbPlanRepository(connection, cache.clear) };
};
