interface Props {
  planId: string;
  label: string;
  isConfirmingDelete: boolean;
  onTurnOffShare: (planId: string) => void;
  onDelete: (planId: string) => void;
}

/** 손상된 계획 한 줄: 열 수 없고 "공유 끄기"·"삭제"(한 번 더 눌러 확인)만 있다 */
export const CorruptedPlanRowView = ({
  planId,
  label,
  isConfirmingDelete,
  onTurnOffShare,
  onDelete,
}: Props) => (
  <li className="corrupted-plan-row">
    <span className="corrupted-plan-row__label">{label}</span>
    <button type="button" className="btn btn--sm btn--ghost" onClick={() => onTurnOffShare(planId)}>
      공유 끄기
    </button>
    <button
      type="button"
      className={`btn btn--sm${isConfirmingDelete ? ' btn--danger' : ' btn--ghost'}`}
      aria-label={isConfirmingDelete ? '한 번 더 누르면 삭제' : `${label} 삭제`}
      onClick={() => onDelete(planId)}
    >
      {isConfirmingDelete ? '한 번 더 누르면 삭제' : '삭제'}
    </button>
  </li>
);
