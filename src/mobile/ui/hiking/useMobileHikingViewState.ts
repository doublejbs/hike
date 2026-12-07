import { useMemo } from 'react';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { HikingDevicePorts } from '@mobile/port/HikingDevicePorts';
import {
  describeLocationNotice,
  describeOffRouteBanner,
  describeProgressCard,
  describeSunsetBanner,
} from '@mobile/util/HikingDisplay';
import type { HikingBanner } from '@mobile/util/HikingDisplay';
import { useHikingMapControlsState } from './useHikingMapControlsState';
import { useHikingSessionState } from './useHikingSessionState';

/** 산행 화면 조립: 세션(위치·진행률·이탈·일몰) + 지도 조작 + 카드·배너 문구 */
export const useMobileHikingViewState = (plan: RoutePlan, ports: HikingDevicePorts) => {
  const hiking = useHikingSessionState(plan, ports);
  const controls = useHikingMapControlsState();
  const { session, sunset, nowMs, hasRoute, locationStatus, locationError, staleFixAgeMs } = hiking;

  const card = useMemo(
    () => describeProgressCard({ progress: session.progress, sunset, nowMs, hasRoute }),
    [session.progress, sunset, nowMs, hasRoute],
  );

  const banners = useMemo(() => {
    const list: HikingBanner[] = [];
    const offRouteBanner = describeOffRouteBanner(session.offRoute, session.progress);
    const sunsetBanner = describeSunsetBanner(sunset);

    if (offRouteBanner !== null) {
      list.push(offRouteBanner);
    }

    if (sunsetBanner !== null) {
      list.push(sunsetBanner);
    }

    return list;
  }, [session.offRoute, session.progress, sunset]);

  const locationNotice = describeLocationNotice({ status: locationStatus, error: locationError, staleFixAgeMs });
  // 권한 거부·대략 위치·감시 실패로 위치를 받을 수 없으면 "위치를 찾는 중…" 대신 안내만 보인다
  const isCardVisible = !(card.isLocating && locationNotice?.canRetry === true);

  const mapViewState = useMemo(
    () => ({
      fix: session.latestFix,
      heading: session.heading,
      isFollowing: controls.isFollowing,
      isHeadingUp: controls.isHeadingUp,
    }),
    [session.latestFix, session.heading, controls.isFollowing, controls.isHeadingUp],
  );

  return {
    card,
    isCardVisible,
    banners,
    locationNotice,
    mapViewState,
    hasFix: session.latestFix !== null,
    thresholdMeters: hiking.thresholdMeters,
    handleRetryPermission: hiking.handleRetryPermission,
    handleSelectThreshold: hiking.handleSelectThreshold,
    handleUserPan: controls.handleUserPan,
    handleFollowMe: controls.handleFollowMe,
    handleToggleHeadingUp: controls.handleToggleHeadingUp,
  };
};
