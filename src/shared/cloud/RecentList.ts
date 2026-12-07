import type { Mountain } from '../model/Mountain';
import { isTransientMountainId } from './MountainCodec';

/** 계정당 최근 본 산 최대 개수 (마이그레이션 트리거와 같은 값) */
export const RECENT_LIMIT = 20;
/** 계정당 즐겨찾기 최대 개수 (마이그레이션 트리거와 같은 값) */
export const FAVORITE_LIMIT = 100;

export interface RecentEntry {
  mountain: Mountain;
  /** ISO 8601 */
  viewedAt: string;
}

export interface RecentTouchResult {
  /** 최신순, id 중복 없음, 최대 RECENT_LIMIT개 */
  list: RecentEntry[];
  /** 한도를 넘어 목록에서 잘려 나간 산 id (서버 행은 서버 트리거가 정리한다) */
  removedIds: string[];
}

/**
 * 산을 본 기록을 맨 앞에 넣는다. 같은 id는 하나로 합치고 시각을 갱신한다.
 * 입력 list는 최신순이라고 가정하며 변경하지 않는다. 임시 산(GPX·동서트레일)은 기록하지 않는다.
 */
export const touchRecent = (
  list: RecentEntry[],
  mountain: Mountain,
  viewedAtIso: string,
): RecentTouchResult => {
  if (isTransientMountainId(mountain.id)) {
    return { list: [...list], removedIds: [] };
  }

  const seenIds = new Set<string>([mountain.id]);
  const merged: RecentEntry[] = [{ mountain, viewedAt: viewedAtIso }];

  for (const entry of list) {
    if (!seenIds.has(entry.mountain.id)) {
      seenIds.add(entry.mountain.id);
      merged.push(entry);
    }
  }

  return {
    list: merged.slice(0, RECENT_LIMIT),
    removedIds: merged.slice(RECENT_LIMIT).map((entry) => entry.mountain.id),
  };
};

/** 즐겨찾기를 더 추가할 수 없는지 */
export const isFavoriteLimitReached = (count: number): boolean => count >= FAVORITE_LIMIT;
