import { PaidFeature } from '@shared/billing/PaidFeature';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { useGlobalActions } from './useGlobalActions';

/** 타이틀바: 현재 산·계획 이름·저장 여부, 전역 동작, GPX 내보내기 잠금(Plus 전용), 비로그인이면 로그인 버튼 */
export const useTitleBarState = () => {
  const mountain = useExploreStore((state) => state.mountain);
  const planName = useRouteStore((state) => state.name);
  const planId = useRouteStore((state) => state.planId);
  const hasRoute = useRouteStore((state) => state.path.length >= 2);
  const { handleSave, handleOpenPlans, handleExportGpx, handleImportGpx } = useGlobalActions();
  const { isAvailable: canExport } = usePaidFeature(PaidFeature.EXPORT);
  const { isSignedIn, handleOpenLogin } = useLoginPromptState();

  return {
    mountain,
    planName,
    planId,
    hasRoute,
    canExport,
    isSignedIn,
    handleSave,
    handleOpenPlans,
    handleExportGpx,
    handleImportGpx,
    handleOpenLogin,
  };
};
