import { describe, expect, it } from 'vitest';
import { OfflinePackFailureKind } from '@mobile/model/OfflinePackFailureKind';
import { OfflinePackStatus } from '@mobile/model/OfflinePackStatus';
import type { OfflinePackFetch, OfflinePackProgress } from '@mobile/offline/OfflinePackDownloader';
import { OfflinePackDownloadError, createOfflinePackDownloader } from '@mobile/offline/OfflinePackDownloader';
import { parseOfflinePackManifestText } from '@mobile/util/OfflinePackManifest';
import { buildManifestPath, toPackKey } from '@mobile/util/OfflinePackPaths';
import { BASE_MAP_TILEJSON_URL } from '@mobile/util/OfflinePackSources';
import { planOfflinePackTiles } from '@mobile/util/OfflinePackTiles';
import {
  createBytesResponse,
  createMemoryPackStorage,
  createPackPlan,
  createTileJsonResponse,
} from './OfflinePackFakes';

const PLAN = createPackPlan();
const PACK_KEY = toPackKey(PLAN.id) ?? '';
const TILE_PLAN = planOfflinePackTiles(PLAN.path);
/** 벡터 + DEM + 글리프 1개 */
const TOTAL_JOBS = TILE_PLAN.tileCount + 1;

interface FetchCall {
  url: string;
  init: RequestInit;
}

/** 주소별 응답을 정하는 가짜 fetch (기본: TileJSON·바이트 200) */
const createFakeFetch = (respond: (url: string, attempt: number) => Response | Error | null = () => null) => {
  const calls: FetchCall[] = [];
  const attempts = new Map<string, number>();

  const fetch: OfflinePackFetch = async (url, init) => {
    calls.push({ url, init });

    const attempt = (attempts.get(url) ?? 0) + 1;

    attempts.set(url, attempt);

    if (init.signal?.aborted) {
      throw new DOMException('aborted', 'AbortError');
    }

    const custom = respond(url, attempt);

    if (custom instanceof Error) {
      throw custom;
    }

    if (custom !== null) {
      return custom;
    }

    return url === BASE_MAP_TILEJSON_URL ? createTileJsonResponse() : createBytesResponse(url);
  };

  return { fetch, calls, attempts };
};

const createDownloader = (fetch: OfflinePackFetch, storage = createMemoryPackStorage()) => ({
  storage,
  downloader: createOfflinePackDownloader({
    fetch,
    storage: storage.port,
    wait: async () => {},
    now: () => new Date('2026-12-09T03:00:00.000Z'),
  }),
});

const readManifest = async (storage: ReturnType<typeof createMemoryPackStorage>) => {
  const text = await storage.port.readText(buildManifestPath(PACK_KEY));

  return text === null ? null : parseOfflinePackManifestText(text, PACK_KEY);
};

const expectFailure = async (promise: Promise<unknown>, kind: OfflinePackFailureKind) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(OfflinePackDownloadError);
  expect((error as OfflinePackDownloadError).kind).toBe(kind);
};

describe('오프라인 팩 내려받기 (F32 — OfflinePackDownloader)', () => {
  it('정상 완료: TileJSON 템플릿으로 벡터·DEM·글리프를 받아 저장하고 매니페스트를 완료로 남긴다', async () => {
    const fake = createFakeFetch();
    const { storage, downloader } = createDownloader(fake.fetch);
    const manifest = await downloader.download({ plan: PLAN, ownerUserId: 'user-a' });

    expect(fake.calls[0]?.url).toBe(BASE_MAP_TILEJSON_URL);
    expect(fake.calls).toHaveLength(1 + TOTAL_JOBS);
    expect(manifest.status).toBe(OfflinePackStatus.COMPLETE);
    expect(manifest.ownerUserId).toBe('user-a');
    expect(manifest.plan).toEqual(PLAN);
    expect(manifest.baseTiles).toHaveLength(TILE_PLAN.baseTiles.length);
    expect(manifest.demTiles).toHaveLength(TILE_PLAN.demTiles.length);
    expect(manifest.byteSize).toBeGreaterThan(0);
    expect(await readManifest(storage)).toEqual(manifest);

    expect(
      fake.calls.some((call) =>
        call.url.startsWith('https://tiles.openfreemap.org/planet/20261201_001001_pt/14/'),
      ),
    ).toBe(true);
    expect(
      fake.calls.some((call) =>
        call.url.startsWith('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/'),
      ),
    ).toBe(true);
    expect(
      fake.calls.some(
        (call) => call.url === 'https://demotiles.maplibre.org/font/Noto%20Sans%20Regular/0-255.pbf',
      ),
    ).toBe(true);
    expect(storage.files.has('offline-packs/glyphs/Noto_Sans_Regular/0-255.pbf')).toBe(true);
  });

  it('요청에 쿠키·인증 정보를 싣지 않는다 (credentials omit, 리퍼러 없음, 헤더 없음)', async () => {
    const fake = createFakeFetch();
    const { downloader } = createDownloader(fake.fetch);

    await downloader.download({ plan: PLAN, ownerUserId: 'user-a' });

    expect(fake.calls.every((call) => call.init.credentials === 'omit')).toBe(true);
    expect(fake.calls.every((call) => call.init.referrerPolicy === 'no-referrer')).toBe(true);
    expect(fake.calls.every((call) => call.init.headers === undefined)).toBe(true);
  });

  it('진행률: 0부터 전체까지 하나씩 늘어난다', async () => {
    const fake = createFakeFetch();
    const { downloader } = createDownloader(fake.fetch);
    const progress: OfflinePackProgress[] = [];

    await downloader.download({
      plan: PLAN,
      ownerUserId: 'user-a',
      onProgress: (value) => progress.push(value),
    });

    expect(progress[0]).toEqual({ completed: 0, total: TOTAL_JOBS });
    expect(progress.at(-1)).toEqual({ completed: TOTAL_JOBS, total: TOTAL_JOBS });
    expect(progress.map((value) => value.completed)).toEqual(
      Array.from({ length: TOTAL_JOBS + 1 }, (_, index) => index),
    );
  });

  it('404·204(빈 칸)는 건너뛰고 매니페스트 목록에서 뺀다', async () => {
    const fake = createFakeFetch((url) =>
      url.includes('/terrarium/12/')
        ? new Response(null, { status: 404 })
        : url.includes('/planet/') && url.includes('/14/')
          ? new Response(null, { status: 204 })
          : null,
    );
    const { downloader } = createDownloader(fake.fetch);
    const manifest = await downloader.download({ plan: PLAN, ownerUserId: 'user-a' });

    expect(manifest.status).toBe(OfflinePackStatus.COMPLETE);
    expect(manifest.demTiles.some((key) => key.startsWith('12/'))).toBe(false);
    expect(manifest.baseTiles.some((key) => key.startsWith('14/'))).toBe(false);
    expect(manifest.baseTiles.some((key) => key.startsWith('13/'))).toBe(true);
  });

  it('네트워크 오류는 2번 다시 시도하고, 그래도 실패하면 실패 — 매니페스트는 "받는 중"으로 남는다', async () => {
    const failingUrl = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/';
    const fake = createFakeFetch((url) =>
      url.startsWith(failingUrl) ? new TypeError('Failed to fetch') : null,
    );
    const { storage, downloader } = createDownloader(fake.fetch);

    await expectFailure(
      downloader.download({ plan: PLAN, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.NETWORK,
    );

    const failingAttempts = [...fake.attempts.entries()].filter(([url]) => url.startsWith(failingUrl));

    expect(failingAttempts.some(([, count]) => count === 3)).toBe(true);
    expect(failingAttempts.every(([, count]) => count <= 3)).toBe(true);
    expect((await readManifest(storage))?.status).toBe(OfflinePackStatus.DOWNLOADING);
  });

  it('일시적 오류는 다시 시도해 성공하면 계속한다 (503 → 200)', async () => {
    const fake = createFakeFetch((url, attempt) =>
      url.includes('/terrarium/10/') && attempt === 1 ? new Response(null, { status: 503 }) : null,
    );
    const { downloader } = createDownloader(fake.fetch);
    const manifest = await downloader.download({ plan: PLAN, ownerUserId: 'user-a' });

    expect(manifest.status).toBe(OfflinePackStatus.COMPLETE);
    expect(manifest.demTiles.some((key) => key.startsWith('10/'))).toBe(true);
  });

  it('다시 시도해도 소용없는 응답(403)은 바로 실패', async () => {
    const fake = createFakeFetch((url) =>
      url.includes('/terrarium/') ? new Response(null, { status: 403 }) : null,
    );
    const { downloader } = createDownloader(fake.fetch);

    await expectFailure(
      downloader.download({ plan: PLAN, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.NETWORK,
    );
    expect(
      [...fake.attempts.entries()].filter(([url]) => url.includes('/terrarium/')).every(([, n]) => n === 1),
    ).toBe(true);
  });

  it('취소(AbortSignal): CANCELLED로 끝나고 매니페스트는 "받는 중"으로 남는다', async () => {
    const controller = new AbortController();
    let count = 0;
    const fake = createFakeFetch(() => {
      count += 1;

      if (count === 5) {
        controller.abort();
      }

      return null;
    });
    const { storage, downloader } = createDownloader(fake.fetch);

    await expectFailure(
      downloader.download({ plan: PLAN, ownerUserId: 'user-a', signal: controller.signal }),
      OfflinePackFailureKind.CANCELLED,
    );
    expect(fake.calls.length).toBeLessThan(1 + TOTAL_JOBS);
    expect((await readManifest(storage))?.status).toBe(OfflinePackStatus.DOWNLOADING);
  });

  it('이어 받기: 끊긴 팩을 다시 받으면 이미 있는 파일은 요청하지 않는다', async () => {
    const failingUrl = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/';
    const first = createFakeFetch((url) => (url.startsWith(failingUrl) ? new TypeError('offline') : null));
    const storage = createMemoryPackStorage();
    const firstRun = createDownloader(first.fetch, storage);

    await expectFailure(
      firstRun.downloader.download({ plan: PLAN, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.NETWORK,
    );

    const savedBefore = storage.writes.filter(
      (path) => path.endsWith('.pbf') || path.endsWith('.png'),
    ).length;
    const second = createFakeFetch();
    const secondRun = createDownloader(second.fetch, storage);
    const manifest = await secondRun.downloader.download({ plan: PLAN, ownerUserId: 'user-a' });
    const tileRequests = second.calls.filter((call) => call.url !== BASE_MAP_TILEJSON_URL);

    expect(savedBefore).toBeGreaterThan(0);
    expect(tileRequests.length).toBe(TOTAL_JOBS - savedBefore);
    expect(manifest.status).toBe(OfflinePackStatus.COMPLETE);
    expect(manifest.baseTiles).toHaveLength(TILE_PLAN.baseTiles.length);
    expect(manifest.demTiles).toHaveLength(TILE_PLAN.demTiles.length);
  });

  it('완료된 팩을 다시 받으면 갱신: 타일을 다시 받고 계획 복사본을 덮어쓴다 (공용 글리프는 있으면 건너뜀)', async () => {
    const storage = createMemoryPackStorage();

    await createDownloader(createFakeFetch().fetch, storage).downloader.download({
      plan: PLAN,
      ownerUserId: 'user-a',
    });

    const second = createFakeFetch();
    const renamed = { ...PLAN, name: '바뀐 이름', updatedAt: '2026-12-08T00:00:00.000Z' };
    const manifest = await createDownloader(second.fetch, storage).downloader.download({
      plan: renamed,
      ownerUserId: 'user-a',
    });

    expect(second.calls).toHaveLength(1 + TILE_PLAN.tileCount);
    expect(manifest.plan.name).toBe('바뀐 이름');
  });

  it('허용하지 않은 호스트의 TileJSON 템플릿은 거부하고 타일을 요청하지 않는다', async () => {
    const fake = createFakeFetch((url) =>
      url === BASE_MAP_TILEJSON_URL ? createTileJsonResponse('https://evil.example/{z}/{x}/{y}.pbf') : null,
    );
    const { storage, downloader } = createDownloader(fake.fetch);

    await expectFailure(
      downloader.download({ plan: PLAN, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.BLOCKED_URL,
    );
    expect(fake.calls).toHaveLength(1);
    expect(storage.files.size).toBe(0);
  });

  it('잘못된 계획(검증 실패·경로 없음·계정 없음)은 요청 없이 거부', async () => {
    const fake = createFakeFetch();
    const { downloader } = createDownloader(fake.fetch);

    await expectFailure(
      downloader.download({ plan: { ...PLAN, path: 'x' } as never, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.INVALID_PLAN,
    );
    await expectFailure(
      downloader.download({ plan: { ...PLAN, path: [] }, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.INVALID_PLAN,
    );
    await expectFailure(
      downloader.download({ plan: PLAN, ownerUserId: '' }),
      OfflinePackFailureKind.INVALID_PLAN,
    );
    expect(fake.calls).toHaveLength(0);
  });

  it('저장소에 쓰지 못하면 STORAGE', async () => {
    const storage = createMemoryPackStorage();
    const failing = {
      ...storage,
      port: {
        ...storage.port,
        writeBytes: async () => {
          throw new Error('disk full');
        },
      },
    };
    const { downloader } = createDownloader(createFakeFetch().fetch, failing);

    await expectFailure(
      downloader.download({ plan: PLAN, ownerUserId: 'user-a' }),
      OfflinePackFailureKind.STORAGE,
    );
  });
});
