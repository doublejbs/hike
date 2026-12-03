import { useMemo } from 'react';
import type { Mountain } from '@shared/model/Mountain';
import { canFavoriteMountain, toggleFavorite } from '@renderer/cloud/FavoriteService';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';

/** 즐겨찾기 여부 조회와 별 토글 (토글은 서버 응답·되돌리기까지 끝나면 resolve) */
export const useFavoriteState = () => {
  const favorites = useFavoriteStore((state) => state.favorites);
  const pendingIds = useFavoriteStore((state) => state.pendingIds);
  const favoriteIds = useMemo(() => new Set(favorites.map((mountain) => mountain.id)), [favorites]);
  const pendingIdSet = useMemo(() => new Set(pendingIds), [pendingIds]);

  const handleToggleFavorite = async (mountain: Mountain): Promise<void> => {
    await toggleFavorite(mountain);
  };

  return { favoriteIds, pendingIds: pendingIdSet, canFavorite: canFavoriteMountain, handleToggleFavorite };
};
