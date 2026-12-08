import { AccountStatus } from '@renderer/model/AccountStatus';
import { useAccountStore } from '@renderer/state/AccountStore';

/** 비로그인 상태 화면의 "로그인" 버튼: 로그인 여부와 로그인 창 열기 (맥락 안내 없음 — F12-A) */
export const useLoginPromptState = () => {
  const isSignedIn = useAccountStore((state) => state.status === AccountStatus.SIGNED_IN);

  const handleOpenLogin = () => {
    useAccountStore.getState().openLoginDialog();
  };

  return { isSignedIn, handleOpenLogin };
};
