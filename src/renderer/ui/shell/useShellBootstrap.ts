import { useEffect } from 'react';
import { checkDevicePlanImport } from '@renderer/cloud/DevicePlanImport';
import { refreshPlans } from '@renderer/service/PlanService';

/** 본 화면이 마운트되면(로그인 직후·계정 전환) 계정의 계획 목록을 불러오고 기기 계획 가져오기 여부를 확인한다 */
export const useShellBootstrap = () => {
  useEffect(() => {
    void refreshPlans();
    void checkDevicePlanImport();
  }, []);
};
