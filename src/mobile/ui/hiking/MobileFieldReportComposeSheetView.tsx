import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { FieldReportKindPickerView } from '@renderer/ui/report/FieldReportKindPickerView';
import { useFieldReportComposeState } from '@renderer/ui/report/useFieldReportComposeState';
import { useSheetInitialFocus } from './useSheetInitialFocus';

interface Props {
  /** 위치 출처 ("현재 위치" / "지도 가운데 십자선 위치") */
  pointSourceLabel: string;
}

const TITLE_ID = 'm-field-report-title';
const COUNT_ID = 'm-field-report-note-count';
const NOTE_ID = 'm-field-report-note';

/** 현장 제보 작성 시트 (docs/MobileSpec.md 16): 위치 안내·"지도에서 위치 고르기", 종류, 메모·글자 수, 제보하기/취소 */
export const MobileFieldReportComposeSheetView = ({ pointSourceLabel }: Props) => {
  const state = useFieldReportComposeState();
  const sheetRef = useSheetInitialFocus<HTMLDivElement>(state.isOpen);

  if (!state.isOpen) {
    return null;
  }

  return (
    <div className="m-overlay m-overlay--sheet">
      <div
        ref={sheetRef}
        className="m-sheet m-report-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
      >
        <h2 className="m-sheet__title" id={TITLE_ID}>
          현장 제보
        </h2>
        <div className="m-report-sheet__point">
          <span>
            {pointSourceLabel}
            <span className="m-report-sheet__coord num">
              {' '}
              {state.pointText}
              {state.elevationText ? ` · ${state.elevationText}` : ''}
            </span>
          </span>
          <button
            type="button"
            className="m-report-sheet__link"
            disabled={state.isSubmitting}
            onClick={state.handlePickAgain}
          >
            지도에서 위치 고르기
          </button>
        </div>
        <FieldReportKindPickerView
          options={state.kindOptions}
          onSelect={state.handleSelectKind}
          onKeyDown={state.handleKindKeyDown}
        />
        <label className="m-report-sheet__label" htmlFor={NOTE_ID}>
          메모
        </label>
        <textarea
          id={NOTE_ID}
          className="m-report-sheet__note"
          rows={3}
          value={state.note}
          placeholder="예: 정상 직전 데크 계단 일부가 부서졌습니다."
          aria-describedby={COUNT_ID}
          onChange={state.handleNoteChange}
        />
        <div
          id={COUNT_ID}
          className={`m-report-sheet__count num${state.isNoteTooLong ? ' m-report-sheet__count--over' : ''}`}
        >
          {state.noteLength} / {state.noteMaxLength}
        </div>
        {state.draftError ? <CalloutView level={ToastLevel.DANGER}>{state.draftError}</CalloutView> : null}
        <div className="m-report-sheet__actions">
          <button
            type="button"
            className="m-sheet__close"
            disabled={state.isSubmitting}
            onClick={state.handleCancel}
          >
            취소
          </button>
          <button
            type="button"
            className="m-sheet__close m-report-sheet__submit"
            disabled={state.isSubmitting}
            aria-busy={state.isSubmitting}
            onClick={state.handleSubmit}
          >
            {state.isSubmitting ? '제보하는 중…' : '제보하기'}
          </button>
        </div>
      </div>
    </div>
  );
};
