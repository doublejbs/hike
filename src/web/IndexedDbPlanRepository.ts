import type { RoutePlan } from '@shared/model/RoutePlan';
import type { PlanRepository } from '@shared/port/PlanRepository';
import type { DatabaseProvider } from './DatabaseProvider';
import { PLAN_STORE, awaitRequest, awaitTransaction } from './IndexedDbConnection';
import { runWithQuotaRelief, runWithReconnect } from './StorageRetry';

/**
 * 웹 PlanRepository 어댑터 (IndexedDB plans 스토어, 키 = 계획 id). 저장 데이터는 브라우저별이며 사이트 데이터 삭제 시 사라진다.
 * 작업마다 연결 제공자에서 연결을 받고, 닫힌 연결이면 한 번 다시 열어 재시도한다.
 * 저장이 용량 초과(QuotaExceededError)로 실패하면 relieveQuota(조회 캐시 비우기)로 공간을 만든 뒤 한 번 재시도한다.
 */
export class IndexedDbPlanRepository implements PlanRepository {
  private readonly provider: DatabaseProvider;

  private readonly relieveQuota: () => Promise<void>;

  constructor(provider: DatabaseProvider, relieveQuota: () => Promise<void>) {
    this.provider = provider;
    this.relieveQuota = relieveQuota;
  }

  readAll = async (): Promise<unknown[]> =>
    runWithReconnect(this.provider, async (database) => {
      const transaction = database.transaction(PLAN_STORE, 'readonly');

      return awaitRequest<unknown[]>(transaction.objectStore(PLAN_STORE).getAll());
    });

  write = async (plan: RoutePlan): Promise<void> =>
    runWithQuotaRelief(
      async () =>
        runWithReconnect(this.provider, async (database) => {
          const transaction = database.transaction(PLAN_STORE, 'readwrite');

          transaction.objectStore(PLAN_STORE).put(plan);
          await awaitTransaction(transaction);
        }),
      this.relieveQuota,
    );

  remove = async (id: string): Promise<void> =>
    runWithReconnect(this.provider, async (database) => {
      const transaction = database.transaction(PLAN_STORE, 'readwrite');

      transaction.objectStore(PLAN_STORE).delete(id);
      await awaitTransaction(transaction);
    });
}
