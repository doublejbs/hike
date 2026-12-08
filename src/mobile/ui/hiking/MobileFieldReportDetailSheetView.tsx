import type { FieldReport } from '@shared/report/FieldReport';
import { FieldReportKindBadgeView } from '@renderer/ui/report/FieldReportKindBadgeView';
import { useFieldReportDetailState } from '@renderer/ui/report/useFieldReportDetailState';
import { useSheetInitialFocus } from './useSheetInitialFocus';

interface Props {
  report: FieldReport;
  onClose: () => void;
}

const TITLE_ID = 'm-field-report-detail-title';
/** 처음 포커스는 "닫기" (실수로 "삭제"를 누르지 않게) */
const INITIAL_FOCUS_SELECTOR = '[data-initial-focus]';

/** 현장 제보 시트 (docs/MobileSpec.md 16): 종류·메모·경과 시간·만료까지, 내 제보면 삭제(확인 후) */
export const MobileFieldReportDetailSheetView = ({ report, onClose }: Props) => {
  const state = useFieldReportDetailState(report);
  const sheetRef = useSheetInitialFocus<HTMLDivElement>(true, INITIAL_FOCUS_SELECTOR);

  return (
    <div className="m-overlay m-overlay--sheet" onClick={onClose}>
      <div
        ref={sheetRef}
        className="m-sheet m-report-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="m-sheet__title" id={TITLE_ID}>
          <FieldReportKindBadgeView label={state.kindLabel} color={state.kindColor} glyph={state.kindGlyph} />
        </h2>
        <p className="m-report-sheet__meta">
          {state.ageLabel} · {state.expiryLabel}
          {report.isMine ? ' · 내 제보' : ''}
        </p>
        <p className="m-report-sheet__text">{state.note}</p>
        {state.canDelete && state.isConfirmingDelete ? (
          <div className="m-report-sheet__confirm">
            <p className="m-sheet__text">이 제보를 지울까요? 되돌릴 수 없습니다.</p>
            <div className="m-report-sheet__actions">
              <button type="button" className="m-sheet__close" onClick={state.handleCancelDelete}>
                취소
              </button>
              <button
                type="button"
                className="m-sheet__close m-report-sheet__danger"
                onClick={state.handleConfirmDelete}
              >
                삭제
              </button>
            </div>
          </div>
        ) : (
          <div className="m-report-sheet__actions">
            {state.canDelete ? (
              <button
                type="button"
                className="m-sheet__close m-report-sheet__danger"
                disabled={state.isDeleting}
                onClick={state.handleRequestDelete}
              >
                {state.isDeleting ? '지우는 중…' : '삭제'}
              </button>
            ) : null}
            <button type="button" className="m-sheet__close" data-initial-focus onClick={onClose}>
              닫기
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
