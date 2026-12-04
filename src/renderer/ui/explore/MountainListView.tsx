import type { Mountain } from '@shared/model/Mountain';
import { MountainRowView } from './MountainRowView';
import { useMountainListState } from './useMountainListState';

interface Props {
  mountains: Mountain[];
  selectedId: string | null;
  onSelect: (mountain: Mountain) => void;
  ariaLabel: string;
  /** 즐겨찾기 목록 (해제하면 행이 사라지므로 이웃 행으로 포커스를 옮긴다) */
  isFavoritesList?: boolean;
  /** 목록을 설명하는 요소 id (aria-describedby) */
  describedById?: string;
}

/** 산 목록 (행마다 즐겨찾기 별 버튼) */
export const MountainListView = ({
  mountains,
  selectedId,
  onSelect,
  ariaLabel,
  isFavoritesList = false,
  describedById,
}: Props) => {
  const { listRef, favoriteIds, pendingIds, getToggleHandler } = useMountainListState(
    mountains,
    isFavoritesList,
  );

  return (
    <ul className="list" aria-label={ariaLabel} aria-describedby={describedById} ref={listRef}>
      {mountains.map((mountain) => (
        <MountainRowView
          key={mountain.id}
          mountain={mountain}
          isSelected={mountain.id === selectedId}
          onSelect={onSelect}
          isFavorite={favoriteIds.has(mountain.id)}
          isFavoriteBusy={pendingIds.has(mountain.id)}
          onToggleFavorite={getToggleHandler(mountain)}
        />
      ))}
    </ul>
  );
};
