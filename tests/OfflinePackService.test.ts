import { beforeEach, describe, expect, it } from 'vitest';
import { OfflinePackEntryState } from '@mobile/model/OfflinePackEntryState';
import { OfflinePackFailureKind } from '@mobile/model/OfflinePackFailureKind';
import type { OfflinePackFetch } from '@mobile/offline/OfflinePackDownloader';
import { OfflinePackDownloadError } from '@mobile/offline/OfflinePackDownloader';
import { createOfflinePackService } from '@mobile/offline/OfflinePackService';
import { useOfflinePackStore } from '@mobile/state/OfflinePackStore';
import { listOfflinePackPlans, selectVisibleOfflinePacks } from '@mobile/util/OfflinePackIndex';
import {
  OFFLINE_PACK_OWNER_STORAGE_KEY,
  loadOfflinePackOwner,
  resolveOfflinePackOwner,
} from '@mobile/util/OfflinePackOwnerStorage';
import type { OwnerStorage } from '@mobile/util/OfflinePackOwnerStorage';
import { buildManifestPath, toPackKey } from '@mobile/util/OfflinePackPaths';
import { BASE_MAP_TILEJSON_URL } from '@mobile/util/OfflinePackSources';
import {
  createBytesResponse,
  createMemoryPackStorage,
  createPackPlan,
  createTileJsonResponse,
} from './OfflinePackFakes';

const createOwnerStorage = (): OwnerStorage & { items: Map<string, string> } => {
  const items = new Map<string, string>();

  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
};

const fetch: OfflinePackFetch = async (url) =>
  url === BASE_MAP_TILEJSON_URL ? createTileJsonResponse() : createBytesResponse(url);

const createHarness = ({ isOnline = true }: { isOnline?: boolean } = {}) => {
  const storage = createMemoryPackStorage();
  const ownerStorage = createOwnerStorage();
  let online = isOnline;
  const service = createOfflinePackService({
    storage: storage.port,
    fetch,
    isOnline: () => online,
    ownerStorage,
    downloader: { wait: async () => {}, now: () => new Date('2026-12-09T03:00:00.000Z') },
  });

  return {
    storage,
    ownerStorage,
    service,
    setOnline: (value: boolean) => {
      online = value;
    },
  };
};

const visiblePlans = () => {
  const { entries, ownerUserId } = useOfflinePackStore.getState();

  return listOfflinePackPlans(selectVisibleOfflinePacks(entries, ownerUserId));
};

const PLAN_A = createPackPlan({ id: 'plan-a', name: 'A 계정 계획' });
const PLAN_B = createPackPlan({ id: 'plan-b', name: 'B 계정 계획' });

describe('오프라인 팩 서비스 — 계정 분리·로그아웃 (F32 — OfflinePackService)', () => {
  beforeEach(() => {
    useOfflinePackStore.getState().reset();
  });

  it('보일 계정: 로그인 계정, 없으면 마지막으로 알려진 계정', () => {
    expect(resolveOfflinePackOwner('user-a', 'user-b')).toBe('user-a');
    expect(resolveOfflinePackOwner(null, 'user-b')).toBe('user-b');
    expect(resolveOfflinePackOwner(null, null)).toBeNull();
  });

  it('받으면 목록에 그 계정의 계획이 보이고, 타일 색인이 만들어진다', async () => {
    const { service, ownerStorage } = createHarness();

    await service.setSignedInUser('user-a');
    await service.download(PLAN_A, 'user-a');

    expect(ownerStorage.items.get(OFFLINE_PACK_OWNER_STORAGE_KEY)).toBe('user-a');
    expect(visiblePlans().map((plan) => plan.id)).toEqual(['plan-a']);
    expect(service.getTileIndex().size).toBeGreaterThan(0);
    expect(useOfflinePackStore.getState().downloads).toEqual({});
  });

  it('세션이 만료된 채(비로그인) 다시 열어도 마지막 계정의 팩은 보인다', async () => {
    const first = createHarness();

    await first.service.setSignedInUser('user-a');
    await first.service.download(PLAN_A, 'user-a');

    // 같은 기기 파일·저장소로 앱을 다시 시작 (비로그인·오프라인)
    useOfflinePackStore.getState().reset();

    const restarted = createOfflinePackServiceFrom(first);

    await restarted.setSignedInUser(null);

    expect(visiblePlans().map((plan) => plan.id)).toEqual(['plan-a']);
    expect(restarted.getTileIndex().size).toBeGreaterThan(0);
  });

  it('다른 계정의 팩은 보이지 않고 색인에도 들어가지 않는다', async () => {
    const { service, storage, ownerStorage } = createHarness();

    await service.setSignedInUser('user-b');
    await service.download(PLAN_B, 'user-b');
    // 로그인 기록이 A로 남은 채 비로그인으로 열었다고 가정
    ownerStorage.items.set(OFFLINE_PACK_OWNER_STORAGE_KEY, 'user-a');
    await service.setSignedInUser(null);

    expect(useOfflinePackStore.getState().entries).toHaveLength(1);
    expect(visiblePlans()).toEqual([]);
    expect(service.getTileIndex().size).toBe(0);
    expect(storage.files.has(buildManifestPath(toPackKey('plan-b') ?? ''))).toBe(true);
  });

  it('다른 계정으로 로그인하면 이전 계정의 팩을 지운다', async () => {
    const { service, storage } = createHarness();

    await service.setSignedInUser('user-a');
    await service.download(PLAN_A, 'user-a');
    await service.setSignedInUser('user-b');

    expect(storage.files.has(buildManifestPath(toPackKey('plan-a') ?? ''))).toBe(false);
    expect(useOfflinePackStore.getState().entries).toEqual([]);
  });

  it('로그아웃: 이 기기의 팩 폴더(공용 글리프 포함)와 남긴 계정 id를 모두 지운다', async () => {
    const { service, storage, ownerStorage } = createHarness();

    await service.setSignedInUser('user-a');
    await service.download(PLAN_A, 'user-a');
    await service.clearForSignOut();

    expect([...storage.files.keys()]).toEqual([]);
    expect(loadOfflinePackOwner(ownerStorage)).toBeNull();
    expect(useOfflinePackStore.getState().ownerUserId).toBeNull();
    expect(visiblePlans()).toEqual([]);
    expect(service.getTileIndex().size).toBe(0);
  });

  it('로그아웃 뒤 비로그인으로 다시 열면 아무 팩도 보이지 않는다', async () => {
    const { service } = createHarness();

    await service.setSignedInUser('user-a');
    await service.download(PLAN_A, 'user-a');
    await service.clearForSignOut();
    await service.setSignedInUser(null);

    expect(useOfflinePackStore.getState().ownerUserId).toBeNull();
    expect(visiblePlans()).toEqual([]);
  });

  it('오프라인이면 받기를 시작하지 않는다', async () => {
    const { service, storage } = createHarness({ isOnline: false });

    await service.setSignedInUser('user-a');

    const error = await service.download(PLAN_A, 'user-a').catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(OfflinePackDownloadError);
    expect((error as OfflinePackDownloadError).kind).toBe(OfflinePackFailureKind.OFFLINE);
    expect(storage.files.size).toBe(0);
  });

  it('팩 하나 삭제', async () => {
    const { service } = createHarness();

    await service.setSignedInUser('user-a');
    await service.download(PLAN_A, 'user-a');
    await service.download(createPackPlan({ id: 'plan-c', name: 'C' }), 'user-a');
    await service.deletePack(toPackKey('plan-a') ?? '');

    expect(visiblePlans().map((plan) => plan.id)).toEqual(['plan-c']);
  });

  it('손상된 매니페스트는 손상으로 읽히고 삭제할 수 있다', async () => {
    const { service, storage } = createHarness();
    const packKey = toPackKey('plan-x') ?? '';

    await storage.port.writeText(buildManifestPath(packKey), '{"version":1');
    await service.setSignedInUser('user-a');

    const [entry] = useOfflinePackStore.getState().entries;

    expect(entry?.state).toBe(OfflinePackEntryState.CORRUPT);

    await service.deletePack(packKey);

    expect(useOfflinePackStore.getState().entries).toEqual([]);
  });

  it('형식이 아닌 폴더 이름은 팩으로 보지 않는다', async () => {
    const { service, storage } = createHarness();

    await storage.port.writeText('offline-packs/glyphs/x/0-255.pbf', 'g');
    await storage.port.writeText('offline-packs/random/manifest.json', '{}');
    await service.setSignedInUser('user-a');

    expect(useOfflinePackStore.getState().entries).toEqual([]);
  });

  it('받는 중 취소하면 "받는 중" 팩으로 남는다(이어 받기)', async () => {
    const storage = createMemoryPackStorage();
    let calls = 0;
    let cancel: () => void = () => {};
    const service = createOfflinePackService({
      storage: storage.port,
      fetch: async (url, init) => {
        calls += 1;

        if (calls === 4) {
          cancel();
        }

        if (init.signal?.aborted) {
          throw new DOMException('aborted', 'AbortError');
        }

        return url === BASE_MAP_TILEJSON_URL ? createTileJsonResponse() : createBytesResponse(url);
      },
      isOnline: () => true,
      ownerStorage: createOwnerStorage(),
      downloader: { wait: async () => {} },
    });

    cancel = () => service.cancelDownload(PLAN_A.id);
    await service.setSignedInUser('user-a');

    const error = await service.download(PLAN_A, 'user-a').catch((reason: unknown) => reason);

    expect((error as OfflinePackDownloadError).kind).toBe(OfflinePackFailureKind.CANCELLED);
    expect(useOfflinePackStore.getState().entries[0]?.state).toBe(OfflinePackEntryState.INCOMPLETE);
    expect(useOfflinePackStore.getState().downloads).toEqual({});
  });
});

/** 같은 파일·기기 저장소로 서비스를 새로 만든다 (앱 다시 시작) */
const createOfflinePackServiceFrom = (harness: ReturnType<typeof createHarness>) =>
  createOfflinePackService({
    storage: harness.storage.port,
    fetch,
    isOnline: () => false,
    ownerStorage: harness.ownerStorage,
  });
