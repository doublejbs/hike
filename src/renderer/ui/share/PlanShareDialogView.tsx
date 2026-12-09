import { PaidFeature } from '@shared/billing/PaidFeature';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { PaidFeatureLockView } from '@renderer/ui/billing/PaidFeatureLockView';
import { CalloutView } from '@renderer/ui/common/CalloutView';
import { SkeletonRowsView } from '@renderer/ui/common/SkeletonRowsView';
import { PlanShareLinkRowView } from './PlanShareLinkRowView';
import { usePlanShareDialogState } from './usePlanShareDialogState';

const TITLE_ID = 'plan-share-dialog-title';

/** 계획 공유 링크 창 (F31, 데스크탑·웹 모달). Esc·배경 클릭·닫기로 닫는다 */
export const PlanShareDialogView = () => {
  const state = usePlanShareDialogState();

  if (!state.isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" onMouseDown={state.handleBackdropMouseDown}>
      <div
        ref={state.dialogRef}
        className="modal-dialog share-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
      >
        <h2 className="share-dialog__title" id={TITLE_ID}>
          계획 공유
        </h2>
        <p className="share-dialog__meta">{state.planName}</p>
        {state.isLocked ? <PaidFeatureLockView feature={PaidFeature.PLAN_SHARE} /> : null}
        {state.isLoading ? <SkeletonRowsView rows={2} /> : null}
        {state.isLoadFailed ? (
          <CalloutView level={ToastLevel.DANGER}>
            공유 상태를 불러오지 못했습니다.{' '}
            <button type="button" className="btn btn--sm" onClick={state.handleRetry}>
              다시 시도
            </button>
          </CalloutView>
        ) : null}
        {state.isReady ? (
          <>
            {state.siteMessage ? (
              <CalloutView level={ToastLevel.WARNING}>{state.siteMessage}</CalloutView>
            ) : null}
            <PlanShareLinkRowView
              id="plan-share-view"
              label="보기 링크"
              isEnabled={state.isViewEnabled}
              canToggle={state.canToggleView}
              url={state.viewUrl}
              onToggle={state.handleToggleView}
              onCopy={state.handleCopyView}
              onFocusUrl={state.handleFocusUrl}
            />
            <PlanShareLinkRowView
              id="plan-share-edit"
              label="수정 링크"
              isEnabled={state.isEditEnabled}
              canToggle={state.canToggleEdit}
              url={state.editUrl}
              onToggle={state.handleToggleEdit}
              onCopy={state.handleCopyEdit}
              onFocusUrl={state.handleFocusUrl}
            />
            {state.isEditEnabled ? (
              <div className="share-dialog__editors">
                <span className="num">{state.editorCountText}</span>
                {state.isConfirmingRotate ? null : (
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={!state.canRotate}
                    onClick={state.handleRotate}
                  >
                    수정 링크 새로 만들기
                  </button>
                )}
              </div>
            ) : null}
            {state.isConfirmingRotate ? (
              <div className="share-dialog__confirm" role="alert">
                <p className="share-dialog__text">{state.rotateConfirmMessage}</p>
                <div className="button-row">
                  <button type="button" className="btn btn--sm" onClick={state.handleCancelRotate}>
                    취소
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--danger"
                    disabled={!state.canRotate}
                    onClick={state.handleRotate}
                  >
                    새로 만들기
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
        <p className="share-dialog__text">{state.notice}</p>
        <div className="share-dialog__actions">
          <button ref={state.closeRef} type="button" className="btn btn--sm" onClick={state.handleClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
