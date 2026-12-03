import { isRecord } from '@shared/util/TypeGuard';

/** 레코드 형식을 바꾸면 올린다 (예전 형식 레코드는 키가 달라 자연히 미스 → 만료 정리로 지워진다) */
const CACHE_KEY_VERSION = 'v1';

/** 웹 캐시(IndexedDB·메모리) 항목 수 상한. 넘으면 가장 오래 저장한 항목부터 지운다 */
export const MAX_CACHE_ENTRIES = 200;

/** IndexedDB cache 스토어·메모리 캐시 레코드 */
export interface CacheRecord {
  /** 스토어 키 (`v1:<서비스 키>`) */
  key: string;
  savedAt: number;
  /** savedAt + 쓸 때의 maxAgeMs. 정리 기준 */
  expiresAt: number;
  value: unknown;
}

/** 서비스 캐시 키 → 스토어 키 */
export const toCacheStoreKey = (key: string): string => `${CACHE_KEY_VERSION}:${key}`;

export const createCacheRecord = (
  key: string,
  value: unknown,
  maxAgeMs: number,
  now: number,
): CacheRecord => ({
  key: toCacheStoreKey(key),
  savedAt: now,
  expiresAt: now + Math.max(0, maxAgeMs),
  value,
});

export const isCacheRecord = (value: unknown): value is CacheRecord =>
  isRecord(value) &&
  typeof value.key === 'string' &&
  typeof value.savedAt === 'number' &&
  Number.isFinite(value.savedAt) &&
  typeof value.expiresAt === 'number' &&
  'value' in value;

/** 정리 대상인지 (쓸 때 정한 만료 시각이 지났는지) */
export const isCacheRecordExpired = (record: CacheRecord, now: number): boolean => record.expiresAt < now;

/** 항목 수가 상한을 넘은 만큼 (지울 개수) */
export const countExcessEntries = (count: number, maxEntries: number = MAX_CACHE_ENTRIES): number =>
  Math.max(0, count - maxEntries);
