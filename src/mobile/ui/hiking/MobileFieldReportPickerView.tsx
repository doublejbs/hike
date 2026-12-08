interface Props {
  /** 지도가 준비되기 전에는 "이 위치로"를 잠근다 */
  canConfirm: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 십자선 모드 (docs/MobileSpec.md 16): 지도 가운데(가림 영역을 뺀 가운데) 십자선 + "이 위치로"/"취소" */
export const MobileFieldReportPickerView = ({ canConfirm, onConfirm, onCancel }: Props) => (
  <>
    <div className="m-report-crosshair" aria-hidden="true" />
    <div className="m-report-picker" role="toolbar" aria-label="제보 위치 고르기">
      <p className="m-report-picker__text">지도를 움직여 십자선을 제보할 곳에 맞추세요.</p>
      <div className="m-report-sheet__actions">
        <button type="button" className="m-sheet__close" onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          className="m-sheet__close m-report-sheet__submit"
          disabled={!canConfirm}
          onClick={onConfirm}
        >
          이 위치로
        </button>
      </div>
    </div>
  </>
);
