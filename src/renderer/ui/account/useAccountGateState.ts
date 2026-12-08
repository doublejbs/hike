import { useEffect, useState } from 'react';
import { captureBillingReturnFromLocation, startAccount } from '@renderer/cloud/AccountService';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { useAccountStore } from '@renderer/state/AccountStore';
import { shouldShowSessionSplash } from './AccountGate';
import { nextShellKey } from './ShellKey';

/**
 * 본 화면 key: 비로그인 → 로그인은 유지하고, 로그아웃·계정 전환이면 바꾼다 (nextShellKey).
 * 바뀐 렌더에서 곧바로 상태를 고쳐 같은 렌더 안에서 새 key를 쓴다 (이전 key로 커밋되지 않는다).
 */
const useShellKey = (userId: string | null): string => {
  const [shellKey, setShellKey] = useState(() => nextShellKey(null, userId));
  const next = nextShellKey(shellKey, userId);

  if (next !== shellKey) {
    setShellKey(next);
  }

  return `shell-${next.generation}`;
};

/** 앱 게이트: 결제 복귀 주소 정리 → 설정 확인 → 세션 확인을 시작하고 현재 계정 상태와 본 화면 key를 돌려준다 */
export const useAccountGateState = () => {
  const isChecking = useAccountStore((state) => shouldShowSessionSplash(state.status, state.hasCheckedSession));
  const userId = useAccountStore((state) => state.user?.id ?? null);
  const isLoginDialogOpen = useAccountStore((state) => state.isLoginDialogOpen);
  const shellKey = useShellKey(userId);

  useEffect(() => {
    // 세션 확인(OAuth code 처리)보다 먼저 결제 쿼리를 주소에서 지운다
    captureBillingReturnFromLocation();
    void startAccount();
  }, []);

  return {
    isChecking,
    shellKey,
    // 로그인 창이 열려 있으면 본 화면을 inert로 막는다 (포커스·클릭·Esc가 뒤로 가지 않게)
    isShellInert: isLoginDialogOpen,
    configResult: CLOUD_CONFIG_RESULT,
  };
};
