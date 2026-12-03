import { PaidFeature } from '@shared/billing/PaidFeature';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { loadWeatherIfAllowed } from './MountainService';

const canUseWeather = selectCanUseFeature(PaidFeature.WEATHER);

/**
 * 기상 기능(Plus)이 잠김 → 풀림으로 바뀔 때(그리고 시작할 때 이미 풀려 있으면) 현재 산의 예보를 불러온다.
 * 잠긴 동안은 요청하지 않는다. 실제 요청 여부(산이 있고 예보가 IDLE인지)는 loadWeatherIfAllowed가 정한다.
 * 구독을 멈추는 함수를 돌려준다.
 */
export const startPaidWeatherSync = (): (() => void) => {
  let wasAvailable = canUseWeather(useSubscriptionStore.getState());

  if (wasAvailable) {
    void loadWeatherIfAllowed();
  }

  return useSubscriptionStore.subscribe((state) => {
    const isAvailable = canUseWeather(state);

    if (isAvailable && !wasAvailable) {
      void loadWeatherIfAllowed();
    }

    wasAvailable = isAvailable;
  });
};
