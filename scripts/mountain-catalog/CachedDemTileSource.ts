import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DemTileKey, DemTileSource } from './DemSampler';
import { checkPngSignature } from './TerrariumPng';

/** 요청 하나의 제한 시간. 넘으면 실패한 시도로 보고 다시 시도한다 */
export const DEM_FETCH_TIMEOUT_MS = 30_000;

const DEM_TILE_URL_TEMPLATE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const DEFAULT_MAX_CONCURRENT = 8;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 1000;
const PNG_EXTENSION = '.png';
const TEMPORARY_SUFFIX = '.part';

/** url을 받아 바이트로. signal이 끊기면 멈춰야 한다 (멈추지 않아도 제한 시간에 실패로 본다) */
export type FetchBytes = (url: string, signal: AbortSignal) => Promise<Uint8Array>;

interface CachedDemTileSourceOptions {
  /** `<cacheDir>/<z>/<x>/<y>.png` */
  cacheDir: string;
  fetchBytes?: FetchBytes;
  maxConcurrent?: number;
  retries?: number;
  /** n번째 재시도 전 n×이 값만큼 기다린다 */
  retryDelayMs?: number;
  timeoutMs?: number;
}

export interface CachedDemTileSource {
  loadTile: DemTileSource;
  /** 이번 실행에서 네트워크로 받은 타일 수 */
  countFetchedTiles: () => number;
}

/** 동시에 도는 작업 수를 제한한다 */
const createLimiter = (maxConcurrent: number) => {
  let active = 0;
  const waiting: Array<() => void> = [];

  const acquire = async (): Promise<void> => {
    if (active < maxConcurrent) {
      active += 1;

      return;
    }

    await new Promise<void>((resolve) => waiting.push(resolve));
  };

  const release = (): void => {
    const next = waiting.shift();

    if (next) {
      // 자리를 그대로 넘긴다 (active 유지)
      next();

      return;
    }

    active -= 1;
  };

  return async <T>(task: () => Promise<T>): Promise<T> => {
    await acquire();

    try {
      return await task();
    } finally {
      release();
    }
  };
};

const fetchBytesWithFetch: FetchBytes = async (url, signal) => {
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${url}`);
  }

  return new Uint8Array(await response.arrayBuffer());
};

const waitFor = async (milliseconds: number): Promise<void> => {
  if (milliseconds <= 0) {
    return;
  }

  await new Promise((resolve) => setTimeout(resolve, milliseconds));
};

/** signal이 끊기면 promise를 기다리지 않고 실패시킨다 */
const raceAbort = async <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> => {
  let handleAbort = (): void => {};
  const aborted = new Promise<never>((_, reject) => {
    handleAbort = (): void => {
      reject(signal.reason instanceof Error ? signal.reason : new Error('요청 시간이 지났습니다.'));
    };

    if (signal.aborted) {
      handleAbort();
    } else {
      signal.addEventListener('abort', handleAbort, { once: true });
    }
  });

  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener('abort', handleAbort);
  }
};

const formatTileUrl = ({ z, x, y }: DemTileKey): string =>
  DEM_TILE_URL_TEMPLATE.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

/**
 * 디스크에 캐시하는 Terrarium 타일 받기 (F18). 동시 요청 최대 8개, 요청마다 30초 제한.
 * 실패(제한 시간 초과·PNG가 아닌 응답 포함)하면 2번 재시도 후 던진다. PNG 서명을 확인한 뒤에만 캐시에 넣는다
 */
export const createCachedDemTileSource = ({
  cacheDir,
  fetchBytes = fetchBytesWithFetch,
  maxConcurrent = DEFAULT_MAX_CONCURRENT,
  retries = DEFAULT_RETRIES,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  timeoutMs = DEM_FETCH_TIMEOUT_MS,
}: CachedDemTileSourceOptions): CachedDemTileSource => {
  const limit = createLimiter(maxConcurrent);
  let fetchedCount = 0;

  const fetchPngOnce = async (url: string): Promise<Uint8Array> => {
    const signal = AbortSignal.timeout(timeoutMs);
    const bytes = await raceAbort(fetchBytes(url, signal), signal);

    if (!checkPngSignature(bytes)) {
      throw new Error(`PNG가 아닌 응답: ${url}`);
    }

    return bytes;
  };

  const fetchWithRetry = async (url: string): Promise<Uint8Array> => {
    let lastError: unknown;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        await waitFor(retryDelayMs * attempt);
      }

      try {
        return await limit(() => fetchPngOnce(url));
      } catch (error) {
        lastError = error;
      }
    }

    throw new Error(`DEM 타일을 받지 못했습니다 (${retries + 1}번 시도): ${url}`, { cause: lastError });
  };

  const loadTile = async (tile: DemTileKey): Promise<Uint8Array> => {
    const path = join(cacheDir, String(tile.z), String(tile.x), `${tile.y}${PNG_EXTENSION}`);

    if (existsSync(path)) {
      return new Uint8Array(await readFile(path));
    }

    const bytes = await fetchWithRetry(formatTileUrl(tile));
    const temporaryPath = `${path}${TEMPORARY_SUFFIX}`;

    // 중간에 멈춰도 깨진 파일이 캐시로 남지 않도록 임시 파일에 쓴 뒤 옮긴다
    await mkdir(dirname(path), { recursive: true });

    try {
      await writeFile(temporaryPath, bytes);
      await rename(temporaryPath, path);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }

    fetchedCount += 1;

    return bytes;
  };

  return { loadTile, countFetchedTiles: () => fetchedCount };
};
