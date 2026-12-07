import { OFF_ROUTE_THRESHOLD_OPTIONS } from '@shared/domain/field/OffRouteDetector';
import { formatThresholdOption } from '@mobile/util/HikingDisplay';

interface Props {
  thresholdMeters: number;
  onSelect: (meters: number) => void;
  onClose: () => void;
}

/** 이탈 기준 설정 시트 (30·50·100 m, 기기에 저장 — 계정 설정과 별개) */
export const MobileOffRouteThresholdSheetView = ({ thresholdMeters, onSelect, onClose }: Props) => (
  <div className="m-overlay m-overlay--sheet" onClick={onClose}>
    <div
      className="m-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="m-threshold-title"
      onClick={(event) => event.stopPropagation()}
    >
      <h2 className="m-sheet__title" id="m-threshold-title">
        이탈 기준
      </h2>
      <p className="m-sheet__text">경로에서 이 거리 이상 30초 넘게 벗어나면 진동과 배너로 알려 드립니다.</p>
      <div className="m-sheet__options" role="radiogroup" aria-labelledby="m-threshold-title">
        {OFF_ROUTE_THRESHOLD_OPTIONS.map((meters) => {
          const isSelected = meters === thresholdMeters;

          return (
            <button
              key={meters}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`m-sheet__option${isSelected ? ' m-sheet__option--selected' : ''}`}
              onClick={() => onSelect(meters)}
            >
              {formatThresholdOption(meters)}
            </button>
          );
        })}
      </div>
      <button type="button" className="m-sheet__close" onClick={onClose}>
        닫기
      </button>
    </div>
  </div>
);
