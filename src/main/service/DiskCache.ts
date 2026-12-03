import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CacheGuard, CachePort } from '@shared/port/CachePort';
import { isCacheEntryFresh } from '@shared/util/CacheFreshness';

interface CacheEntry {
  savedAt: number;
  value: unknown;
}

const isCacheEntry = (value: unknown): value is CacheEntry =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as CacheEntry).savedAt === 'number' &&
  'value' in value;

/** 데스크탑 CachePort 어댑터: 키를 sha1 파일명으로 바꿔 JSON으로 저장하는 디스크 캐시. 손상된 파일은 캐시 미스로 취급한다 */
export class DiskCache implements CachePort {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  /** 만료되지 않았고(웹과 같은 isCacheEntryFresh 판정, 미래 시각은 미스) guard를 통과한 값만 돌려준다. 형식이 맞지 않으면 캐시 미스 */
  read = async <T>(key: string, maxAgeMs: number, guard: CacheGuard<T>): Promise<T | null> => {
    try {
      const raw = await readFile(this.resolvePath(key), 'utf-8');
      const entry: unknown = JSON.parse(raw);

      if (
        !isCacheEntry(entry) ||
        !isCacheEntryFresh(entry.savedAt, maxAgeMs, Date.now()) ||
        !guard(entry.value)
      ) {
        return null;
      }

      return entry.value;
    } catch {
      return null;
    }
  };

  /** 만료는 읽을 때 판정하므로 maxAgeMs는 쓰지 않는다 */
  write = async (key: string, value: unknown): Promise<void> => {
    const entry: CacheEntry = { savedAt: Date.now(), value };
    const target = this.resolvePath(key);
    // 같은 키를 동시에 써도 임시 파일이 겹치지 않게 고유 접미사를 쓴다
    const temporary = `${target}.${randomUUID()}.tmp`;

    try {
      await mkdir(this.directory, { recursive: true });
      await writeFile(temporary, JSON.stringify(entry), 'utf-8');
      await rename(temporary, target);
    } catch {
      // 캐시 쓰기 실패는 기능에 영향을 주지 않으므로 무시한다
    }
  };

  private resolvePath = (key: string): string => {
    const hash = createHash('sha1').update(key).digest('hex');

    return join(this.directory, `${hash}.json`);
  };
}
