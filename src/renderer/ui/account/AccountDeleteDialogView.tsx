import { ACCOUNT_DELETE_ITEMS, ACCOUNT_DELETE_TITLE } from '@renderer/cloud/AccountDeleteMessage';
import { useAccountDeleteDialogState } from './useAccountDeleteDialogState';

const TITLE_ID = 'account-delete-title';

/** 계정 삭제 확인 창 (F35 — 웹·앱 공용): 지워지는 것과 되돌릴 수 없음을 알리고 취소·계정 삭제 */
export const AccountDeleteDialogView = () => {
  const {
    isOpen,
    isDeleting,
    errorMessage,
    dialogRef,
    cancelButtonRef,
    handleClose,
    handleConfirm,
    handleBackdropMouseDown,
  } = useAccountDeleteDialogState();

  if (!isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        className="modal-dialog account-delete-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
      >
        <h2 className="account-card__title" id={TITLE_ID}>
          {ACCOUNT_DELETE_TITLE}
        </h2>
        <ul className="account-delete-dialog__list">
          {ACCOUNT_DELETE_ITEMS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {errorMessage !== null && (
          <p className="account-delete-dialog__error" role="alert">
            {errorMessage}
          </p>
        )}
        <div className="account-delete-dialog__actions">
          <button ref={cancelButtonRef} type="button" className="btn" onClick={handleClose} disabled={isDeleting}>
            취소
          </button>
          <button type="button" className="btn btn--danger" onClick={handleConfirm} disabled={isDeleting}>
            {isDeleting ? '삭제하는 중…' : '계정 삭제'}
          </button>
        </div>
      </div>
    </div>
  );
};
