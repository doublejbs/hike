import type { ChangeEvent, KeyboardEvent } from 'react';
import type { HikingPace } from '@shared/model/HikingPace';
import type { PackWeight } from '@shared/model/PackWeight';
import type { TimetableOption } from './useTimetableState';

interface Props {
  pace: HikingPace;
  pack: PackWeight;
  /** 휴식 입력 칸 문자열 (입력 중이면 draft) */
  restInput: string;
  paceOptions: TimetableOption<HikingPace>[];
  packOptions: TimetableOption<PackWeight>[];
  onPaceChange: (pace: HikingPace) => void;
  onPackChange: (pack: PackWeight) => void;
  onRestChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onRestBlur: () => void;
  onRestKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/** 산행 시간표 설정 줄: 페이스·짐(세 단 선택), 휴식(걷기 1시간마다 쉬는 분) */
export const TimetableSettingsView = ({
  pace,
  pack,
  restInput,
  paceOptions,
  packOptions,
  onPaceChange,
  onPackChange,
  onRestChange,
  onRestBlur,
  onRestKeyDown,
}: Props) => (
  <div className="timetable-settings">
    <div className="timetable-settings__item">
      <span className="field__label caps">페이스</span>
      <div className="segmented" role="radiogroup" aria-label="페이스">
        {paceOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={pace === option.value}
            className={`segmented__item${pace === option.value ? ' segmented__item--active' : ''}`}
            onClick={() => onPaceChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
    <div className="timetable-settings__item">
      <span className="field__label caps">짐</span>
      <div className="segmented" role="radiogroup" aria-label="짐">
        {packOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={pack === option.value}
            className={`segmented__item${pack === option.value ? ' segmented__item--active' : ''}`}
            onClick={() => onPackChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
    <label className="timetable-settings__item">
      <span className="field__label caps">휴식</span>
      <span className="timetable-settings__rest">
        <input
          className="input timetable-input num"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          value={restInput}
          aria-label="걷기 1시간마다 쉬는 분"
          onChange={onRestChange}
          onBlur={onRestBlur}
          onKeyDown={onRestKeyDown}
        />
        <span className="faint">분/시간</span>
      </span>
    </label>
  </div>
);
