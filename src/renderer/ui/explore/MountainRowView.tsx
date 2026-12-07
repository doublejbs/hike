import type { Mountain } from '@shared/model/Mountain';
import { FavoriteStarButtonView } from './FavoriteStarButtonView';

interface Props {
  mountain: Mountain;
  isSelected: boolean;
  onSelect: (mountain: Mountain) => void;
  isFavorite: boolean;
  /** 즐겨찾기 요청을 기다리는 중 */
  isFavoriteBusy?: boolean;
  /** 없으면 별 버튼을 숨긴다 (임시 산(GPX·동서트레일)) */
  onToggleFavorite?: (mountain: Mountain) => void;
}

export const MountainRowView = ({
  mountain,
  isSelected,
  onSelect,
  isFavorite,
  isFavoriteBusy = false,
  onToggleFavorite,
}: Props) => (
  <li className={`mountain-row${onToggleFavorite ? ' mountain-row--starrable' : ''}`}>
    <button
      type="button"
      className={`list-row${isSelected ? ' list-row--selected' : ''}`}
      aria-current={isSelected ? 'true' : undefined}
      onClick={() => onSelect(mountain)}
    >
      <span className="list-row__main">
        <span className="list-row__title">{mountain.name}</span>
        <span className="list-row__sub">{mountain.nameEn ?? mountain.region}</span>
      </span>
      <span className="list-row__side">
        <span className="list-row__value num">{mountain.elevation.toLocaleString('en-US')}</span>
        <span className="list-row__unit">m</span>
        <span className="list-row__region">{mountain.region}</span>
      </span>
    </button>
    {onToggleFavorite ? (
      <FavoriteStarButtonView
        mountainName={mountain.name}
        isFavorite={isFavorite}
        isBusy={isFavoriteBusy}
        onToggle={() => onToggleFavorite(mountain)}
        className="mountain-row__star"
        mountainId={mountain.id}
      />
    ) : null}
  </li>
);
