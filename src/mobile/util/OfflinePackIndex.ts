import type { RoutePlan } from '@shared/model/RoutePlan';
import { OfflinePackEntryState } from '@mobile/model/OfflinePackEntryState';
import { OfflinePackStatus } from '@mobile/model/OfflinePackStatus';
import { OfflinePackTileKind } from '@mobile/model/OfflinePackTileKind';
import type { OfflinePackManifest } from './OfflinePackManifest';
import type { TileCoord } from './OfflinePackTiles';

/** 기기에 있는 오프라인 팩 하나 (폴더 이름 + 매니페스트 읽기 결과) */
export interface OfflinePackEntry {
  packKey: string;
  state: OfflinePackEntryState;
  /** 손상(CORRUPT)이면 null */
  manifest: OfflinePackManifest | null;
}

/** 매니페스트 읽기 결과 → 팩 항목 */
export const toOfflinePackEntry = (
  packKey: string,
  manifest: OfflinePackManifest | null,
): OfflinePackEntry => {
  if (manifest === null) {
    return { packKey, state: OfflinePackEntryState.CORRUPT, manifest: null };
  }

  return {
    packKey,
    state:
      manifest.status === OfflinePackStatus.COMPLETE
        ? OfflinePackEntryState.COMPLETE
        : OfflinePackEntryState.INCOMPLETE,
    manifest,
  };
};

/** 타일 색인 키 "base/14/13968/6346" */
export const toOfflineTileIndexKey = (kind: OfflinePackTileKind, { z, x, y }: TileCoord): string =>
  `${kind}/${z}/${x}/${y}`;

const savedAtMs = (entry: OfflinePackEntry): number => {
  const time = entry.manifest === null ? Number.NaN : Date.parse(entry.manifest.savedAt);

  return Number.isNaN(time) ? 0 : time;
};

/**
 * 이 계정에 보일 팩 (docs/MobileSpec.md 17.7): 매니페스트의 받은 계정이 ownerUserId와 같은 팩만.
 * 계정을 모르면(로그인 기록 없음) 아무것도 보이지 않는다. 손상된 팩은 계정을 알 수 없어 계정을 알 때만 보인다(삭제만 가능 — 담긴 정보 없음).
 * 최근 저장순
 */
export const selectVisibleOfflinePacks = (
  entries: readonly OfflinePackEntry[],
  ownerUserId: string | null,
): OfflinePackEntry[] => {
  if (ownerUserId === null) {
    return [];
  }

  return entries
    .filter((entry) => entry.manifest === null || entry.manifest.ownerUserId === ownerUserId)
    .sort((a, b) => savedAtMs(b) - savedAtMs(a));
};

/**
 * 타일 → 팩 색인 (지도 프로토콜이 팩 폴더를 훑지 않고 바로 찾게). 완료된 팩만 넣고, 같은 타일이 여러 팩에 있으면 최근 팩
 */
export const buildOfflineTileIndex = (entries: readonly OfflinePackEntry[]): Map<string, string> => {
  const index = new Map<string, string>();
  const complete = entries
    .filter((entry) => entry.state === OfflinePackEntryState.COMPLETE && entry.manifest !== null)
    .sort((a, b) => savedAtMs(a) - savedAtMs(b));

  complete.forEach(({ packKey, manifest }) => {
    if (manifest === null) {
      return;
    }

    manifest.baseTiles.forEach((key) => index.set(`${OfflinePackTileKind.BASE}/${key}`, packKey));
    manifest.demTiles.forEach((key) => index.set(`${OfflinePackTileKind.DEM}/${key}`, packKey));
  });

  return index;
};

/** 계획 id의 팩 (보이는 팩 중에서). 없으면 null */
export const findOfflinePackForPlan = (
  entries: readonly OfflinePackEntry[],
  planId: string,
): OfflinePackEntry | null => entries.find((entry) => entry.manifest?.planId === planId) ?? null;

/** 완료된 팩의 계획 복사본 (오프라인 계획 목록 — 최근 저장순) */
export const listOfflinePackPlans = (entries: readonly OfflinePackEntry[]): RoutePlan[] =>
  entries.flatMap((entry) =>
    entry.state === OfflinePackEntryState.COMPLETE && entry.manifest !== null ? [entry.manifest.plan] : [],
  );

/** 팩 용량 합 (바이트) */
export const sumOfflinePackBytes = (entries: readonly OfflinePackEntry[]): number =>
  entries.reduce((sum, entry) => sum + (entry.manifest?.byteSize ?? 0), 0);
