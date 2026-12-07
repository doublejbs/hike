import { ELEVATION_CHART_ID } from './useHikingElevationChartState';

interface Props {
  /** 고도 그래프 펼침 여부 */
  isOpen: boolean;
  onToggle: () => void;
}

/** 진행 카드·계획 요약 맨 아래의 "고도 그래프" 접기·펼치기 버튼 (docs/MobileSpec.md 12.9) */
export const MobileHikingElevationToggleView = ({ isOpen, onToggle }: Props) => (
  <button
    type="button"
    className="m-hiking-card__toggle"
    aria-expanded={isOpen}
    aria-controls={ELEVATION_CHART_ID}
    onClick={onToggle}
  >
    <span>고도 그래프</span>
    <span
      className={`m-hiking-card__chevron${isOpen ? ' m-hiking-card__chevron--open' : ''}`}
      aria-hidden="true"
    />
  </button>
);
