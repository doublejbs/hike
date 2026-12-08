import { ToastLevel } from '@renderer/model/ToastLevel';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { FieldReportKindPickerView } from './FieldReportKindPickerView';
import { useFieldReportDialogState } from './useFieldReportDialogState';

const TITLE_ID = 'field-report-dialog-title';
const COUNT_ID = 'field-report-note-count';
const NOTE_ID = 'field-report-note';

/** 현장 제보 작성 창 (F22, 데스크탑·웹 모달): 종류 버튼들, 메모와 글자 수, "제보하기"/"취소". Esc·배경 클릭으로 취소 (제출 중 제외) */
export const FieldReportComposeDialogView = () => {
  const state = useFieldReportDialogState();

  if (!state.isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" onMouseDown={state.handleBackdropMouseDown}>
      <div
        ref={state.dialogRef}
        className="modal-dialog report-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
      >
        <h2 className="report-dialog__title" id={TITLE_ID}>
          현장 제보
        </h2>
        <p className="report-dialog__meta num">
          {state.pointText}
          {state.elevationText ? ` · ${state.elevationText}` : ''}
        </p>
        <FieldReportKindPickerView
          options={state.kindOptions}
          onSelect={state.handleSelectKind}
          onKeyDown={state.handleKindKeyDown}
        />
        <label className="report-dialog__label caps" htmlFor={NOTE_ID}>
          메모
        </label>
        <textarea
          ref={state.noteRef}
          id={NOTE_ID}
          className="input report-dialog__note"
          rows={4}
          value={state.note}
          placeholder="예: 정상 직전 데크 계단 일부가 부서져 우회해야 합니다."
          aria-describedby={COUNT_ID}
          onChange={state.handleNoteChange}
        />
        <div id={COUNT_ID} className={`report-dialog__count num${state.isNoteTooLong ? ' report-dialog__count--over' : ''}`}>
          {state.noteLength} / {state.noteMaxLength}
        </div>
        {state.draftError ? <CalloutView level={ToastLevel.DANGER}>{state.draftError}</CalloutView> : null}
        <p className="report-dialog__note-text">{state.visibilityNotice}</p>
        <div className="report-dialog__actions">
          <button type="button" className="btn btn--sm" disabled={state.isSubmitting} onClick={state.handleCancel}>
            취소
          </button>
          <button
            type="button"
            className="btn btn--sm btn--primary"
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
