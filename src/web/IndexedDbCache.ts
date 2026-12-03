import type { CacheGuard, CachePort } from '@shared/port/CachePort';
import { isCacheEntryFresh } from '@shared/util/CacheFreshness';
import { countExcessEntries, createCacheRecord, isCacheRecord, toCacheStoreKey } from './CacheRecord';
import type { DatabaseProvider } from './DatabaseProvider';
import {
  CACHE_EXPIRY_INDEX,
  CACHE_SAVED_AT_INDEX,
  CACHE_STORE,
  awaitRequest,
  awaitTransaction,
} from './IndexedDbConnection';
import { runWithReconnect } from './StorageRetry';

/** 같은 트랜잭션 안에서 항목 수가 상한을 넘으면 저장 시각이 오래된 것부터 지운다 */
const trimToLimit = (store: IDBObjectStore): void => {
  const countRequest = store.count();

  countRequest.onsuccess = () => {
    let remaining = countExcessEntries(countRequest.result);

    if (remaining === 0) {
      return;
    }

    const cursorRequest = store.index(CACHE_SAVED_AT_INDEX).openKeyCursor();

    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;

      if (!cursor || remaining === 0) {
        return;
      }

      store.delete(cursor.primaryKey);
      remaining -= 1;
      cursor.continue();
    };
  };
};

/**
 * 웹 CachePort 어댑터 (IndexedDB). 작업마다 연결 제공자에서 연결을 받고, 닫힌 연결이면 한 번 다시 열어 재시도한다.
 * 쓰기 실패(용량 초과 QuotaExceededError 포함)는 무시하고 캐시 없이 계속 동작한다. 읽기 실패는 캐시 미스.
 * 항목 수는 200개까지 두고 넘으면 오래 저장한 것부터 지운다.
 */
export class IndexedDbCache implements CachePort {
  private readonly provider: DatabaseProvider;

  private readonly now: () => number;

  constructor(provider: DatabaseProvider, now: () => number = Date.now) {
    this.provider = provider;
    this.now = now;
  }

  read = async <T>(key: string, maxAgeMs: number, guard: CacheGuard<T>): Promise<T | null> => {
    try {
      const record: unknown = await runWithReconnect(this.provider, async (database) => {
        const transaction = database.transaction(CACHE_STORE, 'readonly');

        return awaitRequest(transaction.objectStore(CACHE_STORE).get(toCacheStoreKey(key)));
      });

      if (
        !isCacheRecord(record) ||
        !isCacheEntryFresh(record.savedAt, maxAgeMs, this.now()) ||
        !guard(record.value)
      ) {
        return null;
      }

      return record.value;
    } catch {
      return null;
    }
  };

  write = async (key: string, value: unknown, maxAgeMs: number): Promise<void> => {
    try {
      await runWithReconnect(this.provider, async (database) => {
        const transaction = database.transaction(CACHE_STORE, 'readwrite');
        const store = transaction.objectStore(CACHE_STORE);

        store.put(createCacheRecord(key, value, maxAgeMs, this.now()));
        trimToLimit(store);
        await awaitTransaction(transaction);
      });
    } catch {
      // 용량 초과·복제 불가 값 등 쓰기 실패는 기능에 영향을 주지 않으므로 무시한다
    }
  };

  /** expiresAt이 지난 레코드를 지운다 (인덱스 범위 삭제) */
  removeExpired = async (): Promise<void> => {
    try {
      await runWithReconnect(this.provider, async (database) => {
        const transaction = database.transaction(CACHE_STORE, 'readwrite');
        const store = transaction.objectStore(CACHE_STORE);
        const request = store
          .index(CACHE_EXPIRY_INDEX)
          .openKeyCursor(IDBKeyRange.upperBound(this.now(), true));

        request.onsuccess = () => {
          const cursor = request.result;

          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        await awaitTransaction(transaction);
      });
    } catch {
      // 정리 실패는 무시한다 (다음 시작 때 다시 시도)
    }
  };

  /** 캐시를 모두 비운다 (계획 저장이 용량 초과로 실패했을 때 공간 확보용). 실패는 무시한다 */
  clear = async (): Promise<void> => {
    try {
      await runWithReconnect(this.provider, async (database) => {
        const transaction = database.transaction(CACHE_STORE, 'readwrite');

        transaction.objectStore(CACHE_STORE).clear();
        await awaitTransaction(transaction);
      });
    } catch {
      // 비우지 못하면 호출자의 재시도가 같은 오류로 실패한다
    }
  };
}
