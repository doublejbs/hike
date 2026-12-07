import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import {
  formatEastWestTrailRoute,
  formatEastWestTrailTitle,
} from '@shared/domain/eastwesttrail/EastWestTrail';
import {
  formatEastWestTrailKm,
  formatEastWestTrailRegions,
  formatEastWestTrailSectionLabel,
} from '@renderer/util/EastWestTrailFormat';

interface Props {
  section: EastWestTrailSection;
  isSelected: boolean;
  onOpen: (section: EastWestTrailSection) => void;
}

/** 동서트레일 구간 한 행: `N구간` · `<시작> → <끝>` · 공식 km · 시·군·구 (누르면 경로로 연다) */
export const EastWestTrailRowView = ({ section, isSelected, onOpen }: Props) => (
  <li>
    <button
      type="button"
      className={`list-row${isSelected ? ' list-row--selected' : ''}`}
      aria-current={isSelected ? 'true' : undefined}
      title={`${formatEastWestTrailTitle(section)} 경로로 열기`}
      onClick={() => onOpen(section)}
    >
      <span className="list-row__main">
        <span className="list-row__title">{formatEastWestTrailSectionLabel(section)}</span>
        <span className="list-row__sub">{formatEastWestTrailRoute(section)}</span>
      </span>
      <span className="list-row__side">
        <span className="list-row__value num">{formatEastWestTrailKm(section)}</span>
        <span className="list-row__unit">km</span>
        <span className="list-row__region">{formatEastWestTrailRegions(section)}</span>
      </span>
    </button>
  </li>
);
