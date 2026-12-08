import type { CSSProperties, KeyboardEvent } from 'react';
import type { FieldReportKind } from '@shared/report/FieldReportKind';
import type { FieldReportKindOption } from './useFieldReportComposeState';

interface Props {
  options: FieldReportKindOption[];
  onSelect: (kind: FieldReportKind) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}

/** 제보 종류 버튼들 (하나 선택, radiogroup — roving tabindex, 화살표·Home·End로 이동) */
export const FieldReportKindPickerView = ({ options, onSelect, onKeyDown }: Props) => (
  <div className="report-kinds" role="radiogroup" aria-label="제보 종류">
    {options.map((option, index) => (
      <button
        key={option.kind}
        type="button"
        role="radio"
        aria-checked={option.isSelected}
        tabIndex={option.isTabStop ? 0 : -1}
        className={`report-kind${option.isSelected ? ' report-kind--selected' : ''}`}
        style={{ '--report-color': option.color } as CSSProperties}
        onClick={() => onSelect(option.kind)}
        onKeyDown={(event) => onKeyDown(event, index)}
      >
        <span className="report-kind__dot" aria-hidden="true">
          {option.glyph}
        </span>
        <span className="report-kind__label">{option.label}</span>
        <span className="report-kind__hint">{option.hint}</span>
      </button>
    ))}
  </div>
);
