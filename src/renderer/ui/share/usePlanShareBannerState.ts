import { readPlanSharePendingStorage } from '@renderer/cloud/PlanSharePending';
import { joinCurrentPlanShare, requestPlanShareEditLogin } from '@renderer/service/PlanShareService';
import { saveCurrentPlan } from '@renderer/service/PlanService';
import { PlanShareBannerKind } from '@renderer/model/PlanShareBannerKind';
import { usePlanShareStore } from '@renderer/state/PlanShareStore';
import { commitFocusedInput } from '@renderer/util/FocusCommit';
import { PLAN_SHARE_BANNER_TEXTS, resolvePlanShareBanner } from '@renderer/util/PlanShareDisplay';

/**
 * 공유받은 계획 배너 (F31): 종류별 문구, 읽기 전용이면 "내 계획으로 복사", 비로그인 수정 링크면 "로그인",
 * 로그인했지만 아직 편집자가 아니면 "수정 참여"
 */
export const usePlanShareBannerState = () => {
  const share = usePlanShareStore((state) => state.current);
  const kind = resolvePlanShareBanner(share);

  const handleCopy = () => {
    // 입력 중인 값(blur 때 반영)이 빠진 채 저장되지 않게 먼저 blur한다 (읽기 전용이면 저장 = 내 계획으로 복사)
    commitFocusedInput(document);
    void saveCurrentPlan();
  };

  const handleLogin = () => {
    requestPlanShareEditLogin(readPlanSharePendingStorage());
  };

  const handleJoin = () => {
    void joinCurrentPlanShare();
  };

  return {
    isVisible: kind !== null,
    text: kind === null ? null : PLAN_SHARE_BANNER_TEXTS[kind],
    isEditable: kind === PlanShareBannerKind.EDITABLE,
    canCopy: kind !== null && kind !== PlanShareBannerKind.EDITABLE,
    canLogin: kind === PlanShareBannerKind.LOGIN_TO_EDIT,
    canJoin: kind === PlanShareBannerKind.CAN_JOIN,
    handleCopy,
    handleLogin,
    handleJoin,
  };
};
