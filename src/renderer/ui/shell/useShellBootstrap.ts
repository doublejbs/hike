import { useEffect } from 'react';
import { checkDevicePlanImport } from '@renderer/cloud/DevicePlanImport';
import { onGuestSignIn } from '@renderer/cloud/GuestSignIn';
import { refreshSharedPlans } from '@renderer/service/PlanShareService';
import { refreshPlans } from '@renderer/service/PlanService';

/** 계정의 계획 목록·공유받은 계획(F31)을 불러오고 기기 계획 가져오기 여부를 확인한다 */
const loadAccountData = (): void => {
  void refreshPlans();
  void refreshSharedPlans();
  void checkDevicePlanImport();
};

/**
 * 본 화면이 마운트되면(앱 시작·로그아웃·계정 전환) 계정 데이터를 불러온다.
 * 비로그인 → 로그인은 본 화면을 다시 마운트하지 않으므로 그 알림에도 다시 불러온다 (F12-A).
 */
export const useShellBootstrap = () => {
  useEffect(() => {
    loadAccountData();

    return onGuestSignIn(loadAccountData);
  }, []);
};
