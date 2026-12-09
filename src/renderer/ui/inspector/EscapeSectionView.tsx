import { PaidFeature } from '@shared/billing/PaidFeature';
import { EscapeSectionMode } from '@renderer/model/EscapeSectionMode';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import {
  ESCAPE_APPLIED_TEXT,
  ESCAPE_APPLY_BUTTON_TEXT,
  ESCAPE_PACE_APPLIED_TEXT,
  ESCAPE_SECTION_TITLE,
  ESCAPE_SELECT_HINT,
  ESCAPE_UNDO_BUTTON_TEXT,
} from '@renderer/util/EscapeRouteDisplay';
import { EscapeTableView } from './EscapeTableView';
import { useEscapeSectionState } from './useEscapeSectionState';

/** 경로 탭 "탈출로" 섹션 (F28-D). 경로가 없거나 그래프 밖 경로면 보이지 않고, 잠긴 계정에는 잠금 뷰를 보인다 */
export const EscapeSectionView = () => {
  const {
    mode,
    message,
    rows,
    summary,
    selection,
    canUndo,
    isPaceApplied,
    handleSelectRow,
    handleRowClick,
    handleApply,
    handleUndo,
  } = useEscapeSectionState();

  if (mode === EscapeSectionMode.HIDDEN) {
    return null;
  }

  return (
    <div className="inspector-section">
      <div className="inspector-section__header">
        <span className="caps">{ESCAPE_SECTION_TITLE}</span>
        {mode === EscapeSectionMode.READY && isPaceApplied ? <span className="faint">{ESCAPE_PACE_APPLIED_TEXT}</span> : null}
      </div>
      {mode === EscapeSectionMode.LOCKED ? <PaidFeatureLockView feature={PaidFeature.ESCAPE_ROUTE} /> : null}
      {message ? <div className="faint inspector-note">{message}</div> : null}
      {mode === EscapeSectionMode.READY ? (
        <>
          {summary ? <div className="escape-summary num">{summary}</div> : null}
          <EscapeTableView rows={rows} onSelectRow={handleSelectRow} onRowClick={handleRowClick} />
          {selection ? (
            <div className="escape-actions">
              <span className="escape-actions__title">{selection.title}</span>
              <button type="button" className="btn btn--sm" disabled={!selection.canApply} onClick={handleApply}>
                {ESCAPE_APPLY_BUTTON_TEXT}
              </button>
            </div>
          ) : (
            <div className="faint inspector-note">{ESCAPE_SELECT_HINT}</div>
          )}
        </>
      ) : null}
      {canUndo ? (
        <div className="escape-actions">
          <span className="faint">{ESCAPE_APPLIED_TEXT}</span>
          <button type="button" className="btn btn--sm btn--ghost" onClick={handleUndo}>
            {ESCAPE_UNDO_BUTTON_TEXT}
          </button>
        </div>
      ) : null}
    </div>
  );
};
