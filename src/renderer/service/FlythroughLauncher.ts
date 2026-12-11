import { PaidFeature } from '@shared/billing/PaidFeature';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { ensureFeatureAvailable } from '@renderer/cloud/SubscriptionService';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { setEditing } from './RouteService';

/**
 * 가상 등산을 처음부터 재생한다 (지도 툴바·경로 탭 공용).
 * 시작 시점에만 구독을 확인한다 — 잠겨 있으면 구독 화면을 열고, 실행 중 만료로 끊지는 않는다.
 */
export const startFlythrough = (): void => {
  if (!ensureFeatureAvailable(PaidFeature.FLYTHROUGH)) {
    return;
  }

  trackEvent(AnalyticsEvent.FLYTHROUGH_START);
  setEditing(false);
  useFlythroughStore.getState().enter(0);
  useFlythroughStore.getState().setPlaying(true);
};
