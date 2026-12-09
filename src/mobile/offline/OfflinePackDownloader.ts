import type { RoutePlan } from '@shared/model/RoutePlan';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import { OfflinePackFailureKind } from '@mobile/model/OfflinePackFailureKind';
import { OfflinePackStatus } from '@mobile/model/OfflinePackStatus';
import { OfflinePackTileKind } from '@mobile/model/OfflinePackTileKind';
import type { OfflinePackStoragePort } from '@mobile/port/OfflinePackStoragePort';
import type { OfflinePackManifest } from '@mobile/util/OfflinePackManifest';
import {
  OFFLINE_PACK_MANIFEST_VERSION,
  parseOfflinePackManifestText,
  serializeOfflinePackManifest,
} from '@mobile/util/OfflinePackManifest';
import { buildGlyphPath, buildManifestPath, buildTilePath, toPackKey } from '@mobile/util/OfflinePackPaths';
import {
  BASE_MAP_TILEJSON_URL,
  OFFLINE_GLYPH_FONT_STACKS,
  OFFLINE_GLYPH_RANGES,
  buildDemTileUrl,
  buildGlyphUrl,
  fillTileTemplate,
  isAllowedOfflinePackUrl,
  readBaseTileTemplate,
} from '@mobile/util/OfflinePackSources';
import type { OfflinePackTilePlan, TileCoord } from '@mobile/util/OfflinePackTiles';
import { planOfflinePackTiles, toTileKey } from '@mobile/util/OfflinePackTiles';

/** 오프라인 팩 요청에 쓰는 fetch (실제 앱: window.fetch). 쿠키·인증 헤더 없이 부른다 */
export type OfflinePackFetch = (url: string, init: RequestInit) => Promise<Response>;

/** 받기 진행률 */
export interface OfflinePackProgress {
  /** 끝낸 요청 수 (받음·건너뜀·이미 있음 포함) */
  completed: number;
  total: number;
}

/** 받기 실패 (kind로 화면 문구를 정한다 — 원문 오류는 보여 주지 않는다) */
export class OfflinePackDownloadError extends Error {
  readonly kind: OfflinePackFailureKind;

  constructor(kind: OfflinePackFailureKind) {
    super(`오프라인 팩 받기 실패: ${kind}`);
    this.name = 'OfflinePackDownloadError';
    this.kind = kind;
  }
}

export interface OfflinePackDownloaderDependencies {
  fetch: OfflinePackFetch;
  storage: OfflinePackStoragePort;
  /** 동시에 보내는 요청 수 (기본 6) */
  concurrency?: number;
  /** 네트워크 오류 재시도 횟수 (기본 2 — 모두 3번 시도) */
  retryCount?: number;
  /** 재시도 전 기다리기 (테스트는 바로 돌아오는 함수) */
  wait?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export interface OfflinePackDownloadRequest {
  plan: RoutePlan;
  ownerUserId: string;
  signal?: AbortSignal;
  onProgress?: (progress: OfflinePackProgress) => void;
}

const DEFAULT_CONCURRENCY = 6;
const DEFAULT_RETRY_COUNT = 2;
const RETRY_DELAY_MS = 600;
/** 바다처럼 데이터가 없는 칸: 건너뛴다 */
const SKIPPABLE_STATUSES = new Set([204, 404]);
/** 다시 시도해 볼 만한 서버 응답 */
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
/** 쿠키·인증 정보 없이, 캐시는 평소대로 */
const REQUEST_INIT: RequestInit = { credentials: 'omit', referrerPolicy: 'no-referrer' };

const defaultWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** 받을 파일 하나 */
interface DownloadJob {
  url: string;
  path: string;
  /** 타일이면 매니페스트에 남길 종류·키, 공용 글리프면 null */
  tile: { kind: OfflinePackTileKind; key: string } | null;
  /** 이미 있으면 건너뛸지 (이어 받기·공용 글리프) */
  skipIfExists: boolean;
}

/** 한 파일 결과 */
interface JobResult {
  /** 저장했거나 이미 있었으면 그 바이트 수, 404로 건너뛰었으면 null */
  bytes: number | null;
}

const isAbortError = (error: unknown): boolean =>
  error instanceof DOMException
    ? error.name === 'AbortError'
    : (error as { name?: unknown })?.name === 'AbortError';

const throwIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new OfflinePackDownloadError(OfflinePackFailureKind.CANCELLED);
  }
};

/**
 * 오프라인 팩 내려받기 (docs/MobileSpec.md 17.4): TileJSON 조회 → 타일 목록 → 동시성 제한 받기 → 진행률 → 매니페스트 완료.
 * - 404·204(빈 칸)는 건너뛰고, 네트워크 오류·일시적 서버 오류는 retryCount번 다시 시도한 뒤 실패한다.
 * - 취소(signal)·실패면 매니페스트는 "받는 중"으로 남는다. 다시 받으면 이미 있는 파일은 건너뛴다(이어 받기).
 * - 완료된 팩을 다시 받으면 계획 복사본과 타일을 덮어쓴다(갱신).
 * - 요청은 허용한 고정 호스트로만, 쿠키·인증 헤더 없이 보낸다.
 */
export const createOfflinePackDownloader = ({
  fetch,
  storage,
  concurrency = DEFAULT_CONCURRENCY,
  retryCount = DEFAULT_RETRY_COUNT,
  wait = defaultWait,
  now = () => new Date(),
}: OfflinePackDownloaderDependencies) => {
  /** 허용한 주소만 부른다. 끊기면 retryCount번 다시 시도한다 */
  const request = async (url: string, signal: AbortSignal): Promise<Response | null> => {
    if (!isAllowedOfflinePackUrl(url)) {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.BLOCKED_URL);
    }

    for (let attempt = 0; ; attempt += 1) {
      throwIfAborted(signal);

      let response: Response | null = null;

      try {
        response = await fetch(url, { ...REQUEST_INIT, signal });
      } catch (error) {
        if (signal.aborted || isAbortError(error)) {
          throw new OfflinePackDownloadError(OfflinePackFailureKind.CANCELLED);
        }
      }

      if (response !== null && SKIPPABLE_STATUSES.has(response.status)) {
        return null;
      }

      if (response !== null && response.ok) {
        return response;
      }

      const isRetryable = response === null || RETRYABLE_STATUSES.has(response.status);

      if (!isRetryable || attempt >= retryCount) {
        throw new OfflinePackDownloadError(OfflinePackFailureKind.NETWORK);
      }

      await wait(RETRY_DELAY_MS * (attempt + 1));
    }
  };

  const fetchBaseTemplate = async (signal: AbortSignal): Promise<string> => {
    const response = await request(BASE_MAP_TILEJSON_URL, signal);

    if (response === null) {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.NETWORK);
    }

    let tileJson: unknown;

    try {
      tileJson = await response.json();
    } catch {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.NETWORK);
    }

    const template = readBaseTileTemplate(tileJson);

    if (template === null) {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.BLOCKED_URL);
    }

    return template;
  };

  const writeManifest = async (manifest: OfflinePackManifest): Promise<void> => {
    try {
      await storage.writeText(buildManifestPath(manifest.packKey), serializeOfflinePackManifest(manifest));
    } catch {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.STORAGE);
    }
  };

  const runJob = async (job: DownloadJob, signal: AbortSignal): Promise<JobResult> => {
    if (job.skipIfExists) {
      const existingSize = await storage.getSize(job.path);

      if (existingSize !== null) {
        return { bytes: existingSize };
      }
    }

    const response = await request(job.url, signal);

    if (response === null) {
      return { bytes: null };
    }

    let bytes: Uint8Array;

    try {
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (signal.aborted || isAbortError(error)) {
        throw new OfflinePackDownloadError(OfflinePackFailureKind.CANCELLED);
      }

      throw new OfflinePackDownloadError(OfflinePackFailureKind.NETWORK);
    }

    throwIfAborted(signal);

    try {
      await storage.writeBytes(job.path, bytes);
    } catch {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.STORAGE);
    }

    return { bytes: bytes.length };
  };

  /** 일을 concurrency개씩 돌린다. 하나라도 실패하면 나머지를 멈추고 그 오류를 던진다 */
  const runAll = async (
    jobs: DownloadJob[],
    signal: AbortSignal,
    onResult: (job: DownloadJob, result: JobResult) => void,
  ): Promise<void> => {
    const stop = new AbortController();
    const handleOuterAbort = () => stop.abort();
    let nextIndex = 0;
    let firstError: unknown = null;

    signal.addEventListener('abort', handleOuterAbort);

    if (signal.aborted) {
      stop.abort();
    }

    const worker = async (): Promise<void> => {
      while (nextIndex < jobs.length && firstError === null) {
        const job = jobs[nextIndex];

        nextIndex += 1;

        if (job === undefined) {
          return;
        }

        try {
          onResult(job, await runJob(job, stop.signal));
        } catch (error) {
          firstError ??= error;
          stop.abort();
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, jobs.length)) }, worker));
    } finally {
      signal.removeEventListener('abort', handleOuterAbort);
    }

    // 사용자가 취소했으면 다른 실패보다 취소를 알린다
    if (signal.aborted) {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.CANCELLED);
    }

    if (firstError !== null) {
      throw firstError;
    }
  };

  const toJobs = (
    packKey: string,
    kind: OfflinePackTileKind,
    tiles: TileCoord[],
    toUrl: (tile: TileCoord) => string,
    skipIfExists: boolean,
  ): DownloadJob[] =>
    tiles.map((tile) => ({
      url: toUrl(tile),
      path: buildTilePath(packKey, kind, tile),
      tile: { kind, key: toTileKey(tile) },
      skipIfExists,
    }));

  const buildGlyphJobs = (): DownloadJob[] =>
    OFFLINE_GLYPH_FONT_STACKS.flatMap((fontStack) =>
      OFFLINE_GLYPH_RANGES.flatMap((range) => {
        const path = buildGlyphPath(fontStack, range, OFFLINE_GLYPH_FONT_STACKS);

        return path === null
          ? []
          : [{ url: buildGlyphUrl(fontStack, range), path, tile: null, skipIfExists: true }];
      }),
    );

  /** 받기 전 안내용 타일 범위 ("지도 타일 약 N장") */
  const estimate = (plan: RoutePlan): OfflinePackTilePlan => planOfflinePackTiles(plan.path);

  const readExistingManifest = async (packKey: string): Promise<OfflinePackManifest | null> => {
    const text = await storage.readText(buildManifestPath(packKey)).catch(() => null);

    return text === null ? null : parseOfflinePackManifestText(text, packKey);
  };

  const download = async ({
    plan: rawPlan,
    ownerUserId,
    signal = new AbortController().signal,
    onProgress,
  }: OfflinePackDownloadRequest): Promise<OfflinePackManifest> => {
    let plan: RoutePlan;

    try {
      plan = validateRoutePlan(rawPlan);
    } catch {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.INVALID_PLAN);
    }

    const packKey = toPackKey(plan.id);
    const tilePlan = planOfflinePackTiles(plan.path);

    if (packKey === null || ownerUserId.length === 0 || tilePlan.tileCount === 0 || tilePlan.isOverLimit) {
      throw new OfflinePackDownloadError(OfflinePackFailureKind.INVALID_PLAN);
    }

    throwIfAborted(signal);

    // 끊긴 팩(같은 계정)이면 이어 받는다 — 이미 있는 파일은 건너뛴다. 완료된 팩을 다시 받으면 덮어쓴다(갱신)
    const existing = await readExistingManifest(packKey);
    const isResume =
      existing?.status === OfflinePackStatus.DOWNLOADING && existing.ownerUserId === ownerUserId;
    const template = await fetchBaseTemplate(signal);
    const startedManifest: OfflinePackManifest = {
      version: OFFLINE_PACK_MANIFEST_VERSION,
      packKey,
      planId: plan.id,
      ownerUserId,
      plan,
      savedAt: now().toISOString(),
      status: OfflinePackStatus.DOWNLOADING,
      plannedTileCount: tilePlan.tileCount,
      baseTiles: [],
      demTiles: [],
      byteSize: 0,
      minZoom: tilePlan.minZoom,
      baseMaxZoom: tilePlan.baseMaxZoom,
      demMaxZoom: tilePlan.demMaxZoom,
    };

    await writeManifest(startedManifest);

    const jobs = [
      ...toJobs(
        packKey,
        OfflinePackTileKind.BASE,
        tilePlan.baseTiles,
        (tile) => fillTileTemplate(template, tile),
        isResume,
      ),
      ...toJobs(packKey, OfflinePackTileKind.DEM, tilePlan.demTiles, buildDemTileUrl, isResume),
      ...buildGlyphJobs(),
    ];
    const savedTiles: Record<OfflinePackTileKind, Set<string>> = {
      [OfflinePackTileKind.BASE]: new Set(),
      [OfflinePackTileKind.DEM]: new Set(),
    };
    let byteSize = 0;
    let completed = 0;

    onProgress?.({ completed, total: jobs.length });

    await runAll(jobs, signal, (job, result) => {
      completed += 1;

      if (job.tile !== null && result.bytes !== null) {
        savedTiles[job.tile.kind].add(job.tile.key);
        byteSize += result.bytes;
      }

      onProgress?.({ completed, total: jobs.length });
    });

    // 매니페스트 목록은 받을 목록 순서대로 남긴다 (끝난 순서와 상관없이 같은 결과)
    const keep = (kind: OfflinePackTileKind, tiles: TileCoord[]) =>
      tiles.map(toTileKey).filter((key) => savedTiles[kind].has(key));
    const completeManifest: OfflinePackManifest = {
      ...startedManifest,
      savedAt: now().toISOString(),
      status: OfflinePackStatus.COMPLETE,
      baseTiles: keep(OfflinePackTileKind.BASE, tilePlan.baseTiles),
      demTiles: keep(OfflinePackTileKind.DEM, tilePlan.demTiles),
      byteSize,
    };

    await writeManifest(completeManifest);

    return completeManifest;
  };

  return { estimate, download };
};

export type OfflinePackDownloader = ReturnType<typeof createOfflinePackDownloader>;
