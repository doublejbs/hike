import type { RoutePlan } from '@shared/model/RoutePlan';
import { OfflinePackFailureKind } from '@mobile/model/OfflinePackFailureKind';
import type { OfflinePackStoragePort } from '@mobile/port/OfflinePackStoragePort';
import { useOfflinePackStore } from '@mobile/state/OfflinePackStore';
import {
  buildOfflineTileIndex,
  selectVisibleOfflinePacks,
  toOfflinePackEntry,
} from '@mobile/util/OfflinePackIndex';
import type { OfflinePackEntry } from '@mobile/util/OfflinePackIndex';
import type { OfflinePackManifest } from '@mobile/util/OfflinePackManifest';
import { parseOfflinePackManifestText } from '@mobile/util/OfflinePackManifest';
import {
  clearOfflinePackOwner,
  loadOfflinePackOwner,
  resolveOfflinePackOwner,
  saveOfflinePackOwner,
} from '@mobile/util/OfflinePackOwnerStorage';
import type { OwnerStorage } from '@mobile/util/OfflinePackOwnerStorage';
import {
  OFFLINE_PACK_ROOT,
  buildManifestPath,
  buildPackDirectory,
  isPackKey,
} from '@mobile/util/OfflinePackPaths';
import {
  BASE_MAP_TILEJSON_URL,
  isAllowedOfflinePackUrl,
  readBaseTileTemplate,
} from '@mobile/util/OfflinePackSources';
import type { OfflinePackTilePlan } from '@mobile/util/OfflinePackTiles';
import type { OfflinePackDownloaderDependencies, OfflinePackFetch } from './OfflinePackDownloader';
import { OfflinePackDownloadError, createOfflinePackDownloader } from './OfflinePackDownloader';

export interface OfflinePackServiceDependencies {
  storage: OfflinePackStoragePort;
  fetch: OfflinePackFetch;
  isOnline: () => boolean;
  /** 마지막 로그인 계정 id를 남기는 기기 저장소 (localStorage). 없으면 null */
  ownerStorage: OwnerStorage | null;
  /** 내려받기 세부 설정 (테스트: 재시도 대기 없음 등) */
  downloader?: Pick<OfflinePackDownloaderDependencies, 'concurrency' | 'retryCount' | 'wait' | 'now'>;
}

/**
 * 오프라인 팩 서비스 (docs/MobileSpec.md 17): 팩 목록 읽기·계정별 거르기·타일 색인·받기(취소·이어 받기)·삭제·로그아웃 정리.
 * 화면 상태는 OfflinePackStore에 둔다. 실제 앱은 OfflinePackRuntime이 하나 만들어 쓴다
 */
export const createOfflinePackService = ({
  storage,
  fetch,
  isOnline,
  ownerStorage,
  downloader: downloaderOptions = {},
}: OfflinePackServiceDependencies) => {
  const downloader = createOfflinePackDownloader({ fetch, storage, ...downloaderOptions });
  const controllers = new Map<string, AbortController>();
  /** 받는 중인 계획 id → 받기 작업 */
  const tasks = new Map<string, Promise<OfflinePackManifest>>();
  let tileIndex: ReadonlyMap<string, string> = new Map();
  let baseTemplatePromise: Promise<string> | null = null;
  /** 목록 읽기 순번 — 늦게 끝난 이전 읽기가 새 결과를 덮지 않게 */
  let catalogGeneration = 0;

  const store = () => useOfflinePackStore.getState();

  /** 보이는 팩으로 타일 색인을 다시 만든다 (다른 계정의 팩 타일은 쓰지 않는다) */
  const rebuildIndex = (): void => {
    const { entries, ownerUserId } = store();

    tileIndex = buildOfflineTileIndex(selectVisibleOfflinePacks(entries, ownerUserId));
  };

  const readEntry = async (packKey: string): Promise<OfflinePackEntry> => {
    const text = await storage.readText(buildManifestPath(packKey)).catch(() => null);
    const manifest: OfflinePackManifest | null =
      text === null ? null : parseOfflinePackManifestText(text, packKey);

    return toOfflinePackEntry(packKey, manifest);
  };

  /** 기기의 팩 목록을 다시 읽는다 (폴더 이름이 이 코드의 형식이 아닌 것은 무시한다) */
  const refreshCatalog = async (): Promise<OfflinePackEntry[]> => {
    catalogGeneration += 1;

    const generation = catalogGeneration;
    const names = await storage.list(OFFLINE_PACK_ROOT).catch(() => []);
    const entries = await Promise.all(names.filter(isPackKey).map(readEntry));

    if (generation === catalogGeneration) {
      store().setEntries(entries);
      rebuildIndex();
    }

    return entries;
  };

  const removePack = async (packKey: string): Promise<void> => {
    await storage.removeDirectory(buildPackDirectory(packKey));
  };

  /**
   * 로그인 상태가 바뀌었을 때 (셸 마운트·계정 전환): 로그인했으면 그 계정을 기기에 남기고 **다른 계정의 팩을 지운다**.
   * 로그인하지 않았으면(세션 만료·오프라인 포함) 마지막으로 알려진 계정의 팩만 보인다
   */
  const setSignedInUser = async (userId: string | null): Promise<void> => {
    if (userId !== null) {
      saveOfflinePackOwner(ownerStorage, userId);
    }

    const ownerUserId = resolveOfflinePackOwner(userId, loadOfflinePackOwner(ownerStorage));

    store().setOwner(ownerUserId);

    const entries = await refreshCatalog();

    if (userId === null) {
      return;
    }

    const others = entries.filter(
      (entry) => entry.manifest !== null && entry.manifest.ownerUserId !== userId,
    );

    if (others.length > 0) {
      await Promise.all(others.map((entry) => removePack(entry.packKey)));
      await refreshCatalog();
    }
  };

  /** OpenFreeMap 벡터 타일 템플릿 (TileJSON을 한 번 받아 둔다 — 실패하면 다음 요청이 다시 받는다) */
  const getBaseTileTemplate = async (signal: AbortSignal): Promise<string> => {
    baseTemplatePromise ??= (async () => {
      if (!isAllowedOfflinePackUrl(BASE_MAP_TILEJSON_URL)) {
        throw new Error('허용하지 않은 지도 주소입니다.');
      }

      const response = await fetch(BASE_MAP_TILEJSON_URL, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });

      if (!response.ok) {
        throw new Error(`지도 정보를 받지 못했습니다 (${response.status}).`);
      }

      const template = readBaseTileTemplate(await response.json());

      if (template === null) {
        throw new Error('지도 정보 형식이 올바르지 않습니다.');
      }

      return template;
    })().catch((error: unknown) => {
      baseTemplatePromise = null;

      throw error;
    });

    if (signal.aborted) {
      throw new DOMException('요청을 취소했습니다.', 'AbortError');
    }

    return baseTemplatePromise;
  };

  /** 받기 전 안내용 타일 범위 */
  const estimate = (plan: RoutePlan): OfflinePackTilePlan => downloader.estimate(plan);

  const runDownload = async (
    plan: RoutePlan,
    userId: string,
    controller: AbortController,
  ): Promise<OfflinePackManifest> => {
    try {
      return await downloader.download({
        plan,
        ownerUserId: userId,
        signal: controller.signal,
        onProgress: (progress) => {
          if (controllers.get(plan.id) === controller) {
            store().setDownload(plan.id, progress);
          }
        },
      });
    } finally {
      if (controllers.get(plan.id) === controller) {
        controllers.delete(plan.id);
        store().setDownload(plan.id, null);
      }

      await refreshCatalog();
    }
  };

  /**
   * 계획의 오프라인 팩을 받는다 (같은 계획을 받는 중이면 아무것도 하지 않고 null).
   * 오프라인이면 시작하지 않는다. 끝나면(성공·실패·취소) 목록과 색인을 다시 읽는다
   */
  const download = async (plan: RoutePlan, userId: string): Promise<OfflinePackManifest | null> => {
    if (controllers.has(plan.id)) {
      return null;
    }

    if (!isOnline()) {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.OFFLINE);
    }

    const controller = new AbortController();

    controllers.set(plan.id, controller);
    store().setDownload(plan.id, { completed: 0, total: 0 });

    const task = runDownload(plan, userId, controller);

    tasks.set(plan.id, task);

    try {
      return await task;
    } finally {
      if (tasks.get(plan.id) === task) {
        tasks.delete(plan.id);
      }
    }
  };

  const cancelDownload = (planId: string): void => {
    controllers.get(planId)?.abort();
  };

  const cancelAllDownloads = (): void => {
    controllers.forEach((controller) => controller.abort());
  };

  /** 멈춘 받기가 쓰던 파일까지 끝날 때를 기다린다 (지운 뒤에 늦은 쓰기가 파일을 다시 만들지 않게) */
  const waitForTasks = async (planIds: string[]): Promise<void> => {
    await Promise.allSettled(planIds.flatMap((planId) => tasks.get(planId) ?? []));
  };

  /** 팩 하나를 지운다 (받는 중이면 먼저 멈춘다) */
  const deletePack = async (packKey: string): Promise<void> => {
    const entry = store().entries.find((item) => item.packKey === packKey);

    if (entry?.manifest) {
      cancelDownload(entry.manifest.planId);
      await waitForTasks([entry.manifest.planId]);
    }

    await removePack(packKey);
    await refreshCatalog();
  };

  /**
   * 로그아웃 (설정의 "로그아웃"): 받는 중인 것을 멈추고 이 기기의 오프라인 팩 폴더(공용 글리프 포함)를 통째로 지우고
   * 남긴 계정 id도 지운다
   */
  const clearForSignOut = async (): Promise<void> => {
    cancelAllDownloads();
    await waitForTasks([...tasks.keys()]);
    clearOfflinePackOwner(ownerStorage);
    store().setOwner(null);
    await storage.removeDirectory(OFFLINE_PACK_ROOT);
    await refreshCatalog();
  };

  return {
    getTileIndex: (): ReadonlyMap<string, string> => tileIndex,
    getBaseTileTemplate,
    refreshCatalog,
    setSignedInUser,
    estimate,
    download,
    cancelDownload,
    cancelAllDownloads,
    deletePack,
    clearForSignOut,
  };
};

export type OfflinePackService = ReturnType<typeof createOfflinePackService>;
