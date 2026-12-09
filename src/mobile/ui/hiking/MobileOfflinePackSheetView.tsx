import { OfflinePackSheetMode } from '@mobile/model/OfflinePackSheetMode';
import { useSheetInitialFocus } from './useSheetInitialFocus';

interface Props {
  mode: OfflinePackSheetMode;
  /** "지도 타일 약 N장을 받습니다…" */
  confirmText: string;
  /** 저장한 팩 용량 "12.3 MB" */
  sizeText: string;
  /** Plus가 열려 있어 다시 받을 수 있는지 */
  canRedownload: boolean;
  isDeleting: boolean;
  onConfirmDownload: () => void;
  onRedownload: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onClose: () => void;
}

const TITLE_ID = 'm-offline-pack-title';
/** 처음 포커스는 "취소"·"닫기" (실수로 받기·삭제를 누르지 않게) */
const INITIAL_FOCUS_SELECTOR = '[data-initial-focus]';

/**
 * 오프라인 팩 시트 (docs/MobileSpec.md 17.6): 받기 확인("지도 타일 약 N장") / 저장됨(다시 받기·삭제) / 삭제 확인.
 * 위성영상·등산로·날씨는 담지 않는다는 안내를 함께 보인다
 */
export const MobileOfflinePackSheetView = ({
  mode,
  confirmText,
  sizeText,
  canRedownload,
  isDeleting,
  onConfirmDownload,
  onRedownload,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onClose,
}: Props) => {
  const sheetRef = useSheetInitialFocus<HTMLDivElement>(true, INITIAL_FOCUS_SELECTOR);

  return (
    <div className="m-overlay m-overlay--sheet" onClick={onClose}>
      <div
        ref={sheetRef}
        className="m-sheet m-pack-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="m-sheet__title" id={TITLE_ID}>
          오프라인 지도
        </h2>
        {mode === OfflinePackSheetMode.CONFIRM_DOWNLOAD && (
          <>
            <p className="m-sheet__text">{confirmText}</p>
            <p className="m-sheet__text m-pack-sheet__note">
              경로 양쪽 2 km의 일반 지도·음영과 계획을 기기에 저장합니다. 위성영상·등산로·날씨는 담지
              않습니다.
            </p>
            <div className="m-pack-sheet__actions">
              <button type="button" className="m-sheet__close" data-initial-focus onClick={onClose}>
                취소
              </button>
              <button
                type="button"
                className="m-sheet__close m-pack-sheet__primary"
                onClick={onConfirmDownload}
              >
                받기
              </button>
            </div>
          </>
        )}
        {mode === OfflinePackSheetMode.MANAGE && (
          <>
            <p className="m-sheet__text">
              이 계획의 지도를 기기에 저장했습니다 ({sizeText}). 통신이 없어도 지도가 보입니다.
            </p>
            <div className="m-pack-sheet__actions">
              <button type="button" className="m-sheet__close m-pack-sheet__danger" onClick={onRequestDelete}>
                삭제
              </button>
              {canRedownload ? (
                <button type="button" className="m-sheet__close" onClick={onRedownload}>
                  다시 받기
                </button>
              ) : null}
              <button type="button" className="m-sheet__close" data-initial-focus onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        )}
        {mode === OfflinePackSheetMode.CONFIRM_DELETE && (
          <>
            <p className="m-sheet__text">
              이 계획의 오프라인 지도를 지울까요? 다시 받으려면 인터넷 연결이 필요합니다.
            </p>
            <div className="m-pack-sheet__actions">
              <button type="button" className="m-sheet__close" data-initial-focus onClick={onCancelDelete}>
                취소
              </button>
              <button
                type="button"
                className="m-sheet__close m-pack-sheet__danger"
                disabled={isDeleting}
                onClick={onConfirmDelete}
              >
                {isDeleting ? '지우는 중…' : '삭제'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
