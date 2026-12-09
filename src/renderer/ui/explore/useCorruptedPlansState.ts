import { useState } from 'react';
import { turnOffCorruptedPlanShare } from '@renderer/service/PlanShareService';
import { deletePlan } from '@renderer/service/PlanService';
import { usePlanStore } from '@renderer/state/PlanStore';
import { CORRUPTED_PLANS_NOTICE, formatCorruptedPlanCount } from '@renderer/util/PlanShareDisplay';

/** 손상된 계획 묶음 (F31 — 서버 계획 중 내용을 읽을 수 없는 것): 공유 끄기·삭제(한 번 더 눌러 확인)만 할 수 있다 */
export const useCorruptedPlansState = () => {
  const corruptedIds = usePlanStore((state) => state.corruptedIds);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const handleDelete = (planId: string) => {
    if (confirmingId !== planId) {
      setConfirmingId(planId);

      return;
    }

    setConfirmingId(null);
    void deletePlan(planId);
  };

  const handleTurnOffShare = (planId: string) => {
    setConfirmingId(null);
    void turnOffCorruptedPlanShare(planId);
  };

  return {
    planIds: corruptedIds,
    isVisible: corruptedIds.length > 0,
    title: formatCorruptedPlanCount(corruptedIds.length),
    notice: CORRUPTED_PLANS_NOTICE,
    confirmingId,
    handleDelete,
    handleTurnOffShare,
  };
};
