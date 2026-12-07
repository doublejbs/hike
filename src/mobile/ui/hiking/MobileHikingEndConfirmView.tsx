interface Props {
  onCancel: () => void;
  onConfirm: () => void;
}

/** "산행 종료" 확인 창 — 종료하면 계획 상세로 돌아간다 (산행 상태는 남지 않는다) */
export const MobileHikingEndConfirmView = ({ onCancel, onConfirm }: Props) => (
  <div className="m-overlay" onClick={onCancel}>
    <div
      className="m-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="m-hiking-end-title"
      aria-describedby="m-hiking-end-text"
      onClick={(event) => event.stopPropagation()}
    >
      <h2 className="m-dialog__title" id="m-hiking-end-title">
        산행을 종료할까요?
      </h2>
      <p className="m-dialog__text" id="m-hiking-end-text">
        진행 상황은 저장되지 않습니다.
      </p>
      <div className="m-dialog__actions">
        <button type="button" className="m-dialog__button" onClick={onCancel} autoFocus>
          계속하기
        </button>
        <button type="button" className="m-dialog__button m-dialog__button--danger" onClick={onConfirm}>
          산행 종료
        </button>
      </div>
    </div>
  </div>
);
