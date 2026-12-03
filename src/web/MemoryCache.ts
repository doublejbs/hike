import type { CacheGuard, CachePort } from '@shared/port/CachePort';
import { isCacheEntryFresh } from '@shared/util/CacheFreshness';
import type { CacheRecord } from './CacheRecord';
import { MAX_CACHE_ENTRIES, createCacheRecord, isCacheRecordExpired } from './CacheRecord';

/** IndexedDB를 쓸 수 없을 때의 CachePort (탭을 닫으면 사라진다). 항목 수 상한은 IndexedDB 캐시와 같다 */
export class MemoryCache implements CachePort {
  private readonly records = new Map<string, CacheRecord>();

  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  read = async <T>(key: string, maxAgeMs: number, guard: CacheGuard<T>): Promise<T | null> => {
    const record = this.records.get(key);

    if (!record || !isCacheEntryFresh(record.savedAt, maxAgeMs, this.now()) || !guard(record.value)) {
      return null;
    }

    // IndexedDB(구조화 복제)와 같이 호출자가 결과를 바꿔도 캐시가 바뀌지 않게 복사본을 준다
    return structuredClone(record.value);
  };

  write = async (key: string, value: unknown, maxAgeMs: number): Promise<void> => {
    const now = this.now();

    for (const [recordKey, record] of this.records) {
      if (isCacheRecordExpired(record, now)) {
        this.records.delete(recordKey);
      }
    }

    this.records.delete(key);
    this.records.set(key, createCacheRecord(key, structuredClone(value), maxAgeMs, now));

    while (this.records.size > MAX_CACHE_ENTRIES) {
      const oldest = this.records.keys().next();

      if (oldest.done) {
        break;
      }

      this.records.delete(oldest.value);
    }
  };
}
