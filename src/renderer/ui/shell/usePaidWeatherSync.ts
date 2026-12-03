import { useEffect } from 'react';
import { startPaidWeatherSync } from '@renderer/service/PaidWeatherSync';

/** 기상 기능(Plus)이 풀리면 현재 산의 예보를 불러온다 — 잠긴 동안은 예보를 요청하지 않는다 */
export const usePaidWeatherSync = () => {
  useEffect(() => startPaidWeatherSync(), []);
};
