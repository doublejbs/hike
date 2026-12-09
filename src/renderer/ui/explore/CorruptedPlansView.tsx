import { formatCorruptedPlanLabel } from '@renderer/util/PlanShareDisplay';
import { CorruptedPlanRowView } from './CorruptedPlanRowView';
import { useCorruptedPlansState } from './useCorruptedPlansState';

/** 저장된 계획 아래 "손상된 계획 N개" 묶음 (F31 — 서버 계획만, 없으면 그리지 않는다) */
export const CorruptedPlansView = () => {
  const { planIds, isVisible, title, notice, confirmingId, handleDelete, handleTurnOffShare } =
    useCorruptedPlansState();

  if (!isVisible) {
    return null;
  }

  return (
    <div className="corrupted-plans" role="group" aria-label={title}>
      <div className="corrupted-plans__header caps">{title}</div>
      <p className="corrupted-plans__notice">{notice}</p>
      <ul className="list">
        {planIds.map((planId) => (
          <CorruptedPlanRowView
            key={planId}
            planId={planId}
            label={formatCorruptedPlanLabel(planId)}
            isConfirmingDelete={confirmingId === planId}
            onTurnOffShare={handleTurnOffShare}
            onDelete={handleDelete}
          />
        ))}
      </ul>
    </div>
  );
};
