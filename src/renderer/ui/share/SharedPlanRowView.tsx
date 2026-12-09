import type { SharedPlanEntry } from '@shared/share/PlanShareCodec';
import { formatDateTime } from '@renderer/util/Format';
import { formatSharedPlanMountain, formatSharedPlanName } from '@renderer/util/PlanShareDisplay';

interface Props {
  entry: SharedPlanEntry;
  isCurrent: boolean;
  onOpen: (entry: SharedPlanEntry) => void;
  onLeave: (token: string) => void;
}

/** 공유받은 계획 한 줄(요약 — 이름·산·수정 시각): 누르면 그 수정 링크로 열고, "나가기"로 편집자에서 빠진다 */
export const SharedPlanRowView = ({ entry, isCurrent, onOpen, onLeave }: Props) => (
  <li className="plan-row">
    <button
      type="button"
      className={`list-row${isCurrent ? ' list-row--selected' : ''}`}
      onClick={() => onOpen(entry)}
      title="공유받은 계획 열기"
    >
      <span className="list-row__main">
        <span className="list-row__title">{formatSharedPlanName(entry.planName)}</span>
        <span className="list-row__sub">
          {formatSharedPlanMountain(entry.mountainName)} ·{' '}
          <span className="num">{formatDateTime(new Date(entry.updatedAt))}</span> 수정
        </span>
      </span>
    </button>
    <button
      type="button"
      className="btn btn--sm btn--ghost plan-row__leave"
      aria-label={`'${formatSharedPlanName(entry.planName)}' 공유에서 나가기`}
      onClick={() => onLeave(entry.editToken)}
    >
      나가기
    </button>
  </li>
);
