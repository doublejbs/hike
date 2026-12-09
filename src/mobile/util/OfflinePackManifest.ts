import type { RoutePlan } from '@shared/model/RoutePlan';
import { validateRoutePlan } from '@shared/validation/InputValidator';
import { OfflinePackStatus } from '@mobile/model/OfflinePackStatus';
import { isPackKey, toPackKey } from './OfflinePackPaths';

/** 매니페스트 형식 버전 (형식이 바뀌면 올린다 — 다른 버전은 손상으로 본다) */
export const OFFLINE_PACK_MANIFEST_VERSION = 1;

/** 오프라인 팩 매니페스트 (offline-packs/<packKey>/manifest.json — docs/MobileSpec.md 17.3) */
export interface OfflinePackManifest {
  version: number;
  packKey: string;
  planId: string;
  /** 팩을 받은 계정 id — 이 계정(또는 마지막으로 알려진 로그인 계정)에게만 보인다 */
  ownerUserId: string;
  /** 받은 시점 계획 복사본 */
  plan: RoutePlan;
  /** 받기를 마친(또는 시작한) 시각 ISO 8601 */
  savedAt: string;
  status: OfflinePackStatus;
  /** 받을 타일 수 (벡터 + DEM, 범위 계산 결과) */
  plannedTileCount: number;
  /** 실제로 저장한 기본 지도 타일 "z/x/y" (404로 건너뛴 타일은 없다) */
  baseTiles: string[];
  /** 실제로 저장한 DEM 타일 "z/x/y" */
  demTiles: string[];
  /** 저장한 타일 바이트 합 (공용 글리프 제외) */
  byteSize: number;
  minZoom: number;
  baseMaxZoom: number;
  demMaxZoom: number;
}

/** 매니페스트 한 칸에 넣을 수 있는 타일 키 수 상한 (형식이 깨진 큰 파일을 그대로 믿지 않게) */
const MAX_TILE_KEYS = 10_000;
const TILE_KEY_PATTERN = /^\d{1,2}\/\d{1,7}\/\d{1,7}$/;
const MAX_USER_ID_LENGTH = 128;
const MAX_ZOOM = 22;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isZoom = (value: unknown): value is number => isNonNegativeInteger(value) && value <= MAX_ZOOM;

const readTileKeys = (value: unknown): string[] | null => {
  if (!Array.isArray(value) || value.length > MAX_TILE_KEYS) {
    return null;
  }

  return value.every((key) => typeof key === 'string' && TILE_KEY_PATTERN.test(key))
    ? (value as string[])
    : null;
};

const isStatus = (value: unknown): value is OfflinePackStatus =>
  Object.values(OfflinePackStatus).includes(value as OfflinePackStatus);

const readPlan = (value: unknown): RoutePlan | null => {
  try {
    return validateRoutePlan(value);
  } catch {
    return null;
  }
};

/**
 * 읽은 매니페스트 JSON을 검증한다. 형식이 하나라도 틀리면 null (손상 — 삭제만 할 수 있다).
 * 계획은 validateRoutePlan으로 정규화하고, packKey는 폴더 이름(expectedPackKey)·계획 id와 맞아야 한다
 */
export const parseOfflinePackManifest = (
  raw: unknown,
  expectedPackKey: string,
): OfflinePackManifest | null => {
  if (!isRecord(raw) || raw.version !== OFFLINE_PACK_MANIFEST_VERSION || !isPackKey(expectedPackKey)) {
    return null;
  }

  const plan = readPlan(raw.plan);
  const baseTiles = readTileKeys(raw.baseTiles);
  const demTiles = readTileKeys(raw.demTiles);
  const { ownerUserId, savedAt, status } = raw;

  if (
    plan === null ||
    baseTiles === null ||
    demTiles === null ||
    raw.packKey !== expectedPackKey ||
    raw.planId !== plan.id ||
    toPackKey(plan.id) !== expectedPackKey ||
    typeof ownerUserId !== 'string' ||
    ownerUserId.length === 0 ||
    ownerUserId.length > MAX_USER_ID_LENGTH ||
    typeof savedAt !== 'string' ||
    Number.isNaN(Date.parse(savedAt)) ||
    !isStatus(status) ||
    !isNonNegativeInteger(raw.plannedTileCount) ||
    !isNonNegativeInteger(raw.byteSize) ||
    !isZoom(raw.minZoom) ||
    !isZoom(raw.baseMaxZoom) ||
    !isZoom(raw.demMaxZoom)
  ) {
    return null;
  }

  return {
    version: OFFLINE_PACK_MANIFEST_VERSION,
    packKey: expectedPackKey,
    planId: plan.id,
    ownerUserId,
    plan,
    savedAt,
    status,
    plannedTileCount: raw.plannedTileCount,
    baseTiles,
    demTiles,
    byteSize: raw.byteSize,
    minZoom: raw.minZoom,
    baseMaxZoom: raw.baseMaxZoom,
    demMaxZoom: raw.demMaxZoom,
  };
};

/** 매니페스트 텍스트(JSON)를 읽는다. JSON이 아니면 null */
export const parseOfflinePackManifestText = (
  text: string,
  expectedPackKey: string,
): OfflinePackManifest | null => {
  try {
    return parseOfflinePackManifest(JSON.parse(text) as unknown, expectedPackKey);
  } catch {
    return null;
  }
};

export const serializeOfflinePackManifest = (manifest: OfflinePackManifest): string =>
  JSON.stringify(manifest);
