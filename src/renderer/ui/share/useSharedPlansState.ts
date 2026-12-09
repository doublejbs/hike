import type { SharedPlanEntry } from '@shared/share/PlanShareCodec';
import { LoadState } from '@renderer/model/LoadState';
import { leaveSharedPlan, openSharedPlanEntry, refreshSharedPlans } from '@renderer/service/PlanShareService';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';

/** 공유받은 계획 묶음 (F31, 로그인 때만): 목록·열기(그 수정 링크로)·나가기·다시 시도 */
export const useSharedPlansState = () => {
  const received = usePlanShareStore((state) => state.received);
  const receivedState = usePlanShareStore((state) => state.receivedState);
  const currentToken = usePlanShareStore((state) => state.current?.token ?? null);
  const { isSignedIn } = useLoginPromptState();

  const handleOpen = (entry: SharedPlanEntry) => {
    void openSharedPlanEntry(entry);
  };

  const handleLeave = (token: string) => {
    void leaveSharedPlan(token);
  };

  const handleRetry = () => {
    void refreshSharedPlans();
  };

  return {
    entries: received,
    currentToken,
    isVisible: isSignedIn && (received.length > 0 || receivedState === LoadState.ERROR),
    isLoadFailed: receivedState === LoadState.ERROR,
    handleOpen,
    handleLeave,
    handleRetry,
  };
};
