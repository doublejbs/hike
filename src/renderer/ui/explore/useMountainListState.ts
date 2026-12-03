import type { Mountain } from '@shared/model/Mountain';
import { useFavoriteStore } from '@renderer/state/FavoriteStore';
import { useFavoriteListFocusState } from './useFavoriteListFocusState';
import { useFavoriteState } from './useFavoriteState';

const isFavoriteNow = (mountainId: string): boolean =>
  useFavoriteStore.getState().favorites.some((favorite) => favorite.id === mountainId);

/**
 * 산 목록의 즐겨찾기 상태와 별 토글.
 * 해제(처리 중이 아닌 즐겨찾기)라면 행이 사라지기 전에 포커스를 옮기고, 해제가 실패해 행이 되돌아오면 포커스를 되돌린다.
 */
export const useMountainListState = (mountains: Mountain[], isFavoritesList: boolean) => {
  const { favoriteIds, pendingIds, canFavorite, handleToggleFavorite } = useFavoriteState();
  const { listRef, moveFocusBeforeRemoval, restoreFocusAfterFailedRemoval } = useFavoriteListFocusState(
    mountains,
    isFavoritesList,
  );

  /** 토글이 끝난 뒤, 옮겨 둔 포커스가 있고 행이 되돌아왔으면(해제 실패) 포커스를 되돌린다 */
  const toggleWithFocusRestore = async (mountain: Mountain, movedTo: HTMLElement | null): Promise<void> => {
    await handleToggleFavorite(mountain);

    if (movedTo !== null && isFavoriteNow(mountain.id)) {
      restoreFocusAfterFailedRemoval(mountain, movedTo);
    }
  };

  const handleToggle = (mountain: Mountain): void => {
    const isRemoval = favoriteIds.has(mountain.id) && !pendingIds.has(mountain.id);
    const movedTo = isRemoval ? moveFocusBeforeRemoval(mountain) : null;

    void toggleWithFocusRestore(mountain, movedTo);
  };

  return {
    listRef,
    favoriteIds,
    pendingIds,
    getToggleHandler: (mountain: Mountain) => (canFavorite(mountain) ? handleToggle : undefined),
  };
};
