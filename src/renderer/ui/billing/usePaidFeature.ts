import type { PaidFeature } from '@shared/billing/PaidFeature';
import { loadSubscription, openSubscriptionDialog } from '@renderer/cloud/SubscriptionService';
import { LoadState } from '@renderer/model/LoadState';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { useLoginPromptState } from '@renderer/ui/account/useLoginPromptState';

/**
 * 유료 기능 잠금 여부 (boolean 셀렉터 — 값이 바뀔 때만 다시 그린다).
 * 판정 시각은 스토어의 clockMs이며 혜택이 끝나는 시각에 SubscriptionService가 맞춘다. 미로드·읽기 실패는 잠금이다.
 * (기능을 시작하는 순간의 검사는 SubscriptionService.ensureFeatureAvailable이 실제 지금 시각으로 다시 한다)
 * 비로그인이면 구독 상태를 읽지 않으므로 "확인 중" 대신 로그인 안내를 보이고, 버튼은 로그인 창을 연다 (F12-A).
 */
export const usePaidFeature = (feature: PaidFeature) => {
  const isAvailable = useSubscriptionStore(selectCanUseFeature(feature));
  const loadState = useSubscriptionStore((state) => state.loadState);
  const { isSignedIn } = useLoginPromptState();

  const handleOpenSubscription = () => {
    openSubscriptionDialog();
  };

  const handleRetry = () => {
    void loadSubscription();
  };

  return {
    isAvailable,
    isSignedOut: !isSignedIn,
    isLoadFailed: isSignedIn && loadState === LoadState.ERROR,
    isChecking: isSignedIn && (loadState === LoadState.IDLE || loadState === LoadState.LOADING),
    openButtonLabel: isSignedIn ? '구독 보기' : '로그인',
    /** 잠금 버튼 스크린리더 안내 뒷부분 (비로그인이면 로그인 창이 열린다) */
    openActionLabel: isSignedIn ? '구독 화면 열기' : '로그인 창 열기',
    handleOpenSubscription,
    handleRetry,
  };
};
