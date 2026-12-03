import { useEffect } from 'react';
import { captureBillingReturnFromLocation, startAccount } from '@renderer/cloud/AccountService';
import { CLOUD_CONFIG_RESULT } from '@renderer/cloud/CloudEnv';
import { useAccountStore } from '@renderer/state/AccountStore';

/** 앱 게이트: 결제 복귀 주소 정리 → 설정 확인 → 세션 확인을 시작하고 현재 계정 상태를 돌려준다 */
export const useAccountGateState = () => {
  const status = useAccountStore((state) => state.status);
  const userId = useAccountStore((state) => state.user?.id ?? null);

  useEffect(() => {
    // 세션 확인(OAuth code 처리)보다 먼저 결제 쿼리를 주소에서 지운다
    captureBillingReturnFromLocation();
    void startAccount();
  }, []);

  return { status, userId, configResult: CLOUD_CONFIG_RESULT };
};
