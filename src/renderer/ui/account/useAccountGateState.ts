import { useEffect } from 'react';
import { startAccount } from '@renderer/cloud/AccountService';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { useAccountStore } from '@renderer/state/AccountStore';

/** 앱 게이트: 설정 확인 → 세션 확인을 시작하고 현재 계정 상태를 돌려준다 */
export const useAccountGateState = () => {
  const status = useAccountStore((state) => state.status);
  const userId = useAccountStore((state) => state.user?.id ?? null);

  useEffect(() => {
    void startAccount();
  }, []);

  return { status, userId, configResult: CLOUD_CONFIG_RESULT };
};
