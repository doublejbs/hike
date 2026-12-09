import type { OfflinePackRow } from '@mobile/util/OfflinePackDisplay';
import { MobileSettingsGroupView } from './MobileSettingsGroupView';

interface Props {
  rows: OfflinePackRow[];
  /** "팩 2개 · 24.6 MB" */
  totalText: string;
  /** 삭제를 확인하는 중인 팩 (없으면 null) */
  confirmingPackKey: string | null;
  /** 지우는 중인 팩 (없으면 null) */
  deletingPackKey: string | null;
  onRequestDelete: (packKey: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (packKey: string) => void;
}

const EMPTY_TEXT = '저장한 오프라인 지도가 없습니다. 계획 상세에서 "오프라인 저장"을 눌러 받을 수 있습니다.';

/** 설정 — 오프라인 지도: 전체 용량, 팩마다 계획 이름·저장일·용량과 삭제(같은 줄에서 확인) */
export const MobileOfflinePacksGroupView = ({
  rows,
  totalText,
  confirmingPackKey,
  deletingPackKey,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: Props) => (
  <MobileSettingsGroupView id="m-settings-offline-packs" title="오프라인 지도">
    {rows.length === 0 ? (
      <div className="m-row m-row--static">
        <span className="m-row__secondary">{EMPTY_TEXT}</span>
      </div>
    ) : (
      <>
        <div className="m-row m-row--static">
          <span className="m-row__primary">{totalText}</span>
          <span className="m-row__secondary">
            계정에서 로그아웃하면 이 기기의 오프라인 지도를 모두 지웁니다.
          </span>
        </div>
        {rows.map((row) => {
          const isConfirming = row.packKey === confirmingPackKey;
          const isDeleting = row.packKey === deletingPackKey;

          return (
            <div key={row.packKey} className="m-row m-row--split">
              <span className="m-pack-row__text">
                <span className="m-row__primary">{row.title}</span>
                <span className="m-row__secondary">
                  {isConfirming ? '이 오프라인 지도를 지울까요?' : row.detail}
                </span>
              </span>
              <span className="m-pack-row__actions">
                {isConfirming ? (
                  <>
                    <button
                      type="button"
                      className="m-pack-row__button m-pack-row__button--muted"
                      onClick={onCancelDelete}
                      disabled={isDeleting}
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="m-pack-row__button"
                      onClick={() => onConfirmDelete(row.packKey)}
                      disabled={isDeleting}
                      aria-label={`${row.title} 오프라인 지도 삭제 확인`}
                    >
                      {isDeleting ? '지우는 중…' : '삭제'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="m-pack-row__button"
                    onClick={() => onRequestDelete(row.packKey)}
                    aria-label={`${row.title} 오프라인 지도 삭제`}
                  >
                    삭제
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </>
    )}
  </MobileSettingsGroupView>
);
