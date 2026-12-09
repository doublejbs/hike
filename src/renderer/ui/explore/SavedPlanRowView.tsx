import { useEffect, useState } from 'react';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { computePathLength } from '@shared/domain/geo/GeoMath';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { formatDateTime, formatDistance } from '@renderer/util/Format';

interface Props {
  plan: RoutePlan;
  isCurrent: boolean;
  onLoad: (plan: RoutePlan) => void;
  onDelete: (planId: string) => void;
  /** 공유 링크 창 열기 (F31) */
  onShare: (plan: RoutePlan) => void;
}

/** 삭제 확인 대기 시간 (ms) */
const CONFIRM_TIMEOUT_MS = 3000;

export const SavedPlanRowView = ({ plan, isCurrent, onLoad, onDelete, onShare }: Props) => {
  const [isConfirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!isConfirming) {
      return undefined;
    }

    const timer = window.setTimeout(() => setConfirming(false), CONFIRM_TIMEOUT_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isConfirming]);

  const handleDelete = () => {
    if (isConfirming) {
      onDelete(plan.id);
      setConfirming(false);

      return;
    }

    setConfirming(true);
  };

  return (
    <li className="plan-row">
      <button
        type="button"
        className={`list-row${isCurrent ? ' list-row--selected' : ''}`}
        onClick={() => onLoad(plan)}
        title="계획 불러오기"
      >
        <span className="list-row__main">
          <span className="list-row__title">{plan.name}</span>
          <span className="list-row__sub">
            {plan.mountain.name} · <span className="num">{formatDistance(computePathLength(plan.path))}</span> ·{' '}
            <span className="num">{formatDateTime(new Date(plan.departure))}</span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="icon-btn plan-row__share"
        aria-label={`'${plan.name}' 공유`}
        title="공유 링크"
        onClick={() => onShare(plan)}
      >
        <IconView name={IconName.LINK} size={12} />
      </button>
      <button
        type="button"
        className={`icon-btn plan-row__delete${isConfirming ? ' plan-row__delete--confirm' : ''}`}
        aria-label={isConfirming ? '한 번 더 누르면 삭제' : '계획 삭제'}
        title={isConfirming ? '한 번 더 누르면 삭제' : '계획 삭제'}
        onClick={handleDelete}
      >
        {isConfirming ? <span className="plan-row__confirm">삭제</span> : <IconView name={IconName.TRASH} size={12} />}
      </button>
    </li>
  );
};
