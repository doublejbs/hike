import { useMemo, useState } from 'react';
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

/** 산행 화면 조립: 세션(위치·진행률·이탈·일몰) + 지도 조작 + 카드·배너 문구 + 고도 그래프 */
export const useMobileHikingViewState = (plan: RoutePlan, ports: HikingDevicePorts) => {
  const hiking = useHikingSessionState(plan, ports);
  const controls = useHikingMapControlsState();
  const { session, sunset, nowMs, hasRoute, routeProfile, locationStatus, locationError, staleFixAgeMs } = hiking;
  // 고도 그래프 펼침 여부 — 화면 메모리에만 둔다 (docs/MobileSpec.md 12.9)
  const [isElevationChartOpen, setIsElevationChartOpen] = useState(true);
  const offRouteState = session.offRoute.state;
  const gpsAltitude = session.acceptedFix?.altitude ?? null;

  const card = useMemo(
    () => describeProgressCard({ progress: session.progress, sunset, nowMs, hasRoute, offRouteState, gpsAltitude }),
    [session.progress, sunset, nowMs, hasRoute, offRouteState, gpsAltitude],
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
  // 그래프는 진행 카드(토글이 있는 곳) 아래에, 진행 지점이 있을 때만 — 경로가 2점 미만이면 숨긴다
  const distanceAlong = session.progress?.distanceAlong ?? null;
  const elevationChart =
    isCardVisible && isElevationChartOpen && routeProfile !== null && distanceAlong !== null
      ? { profile: routeProfile, distanceAlong }
      : null;

  const handleToggleElevationChart = () => {
    setIsElevationChartOpen((isOpen) => !isOpen);
  };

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
    isElevationChartOpen,
    elevationChart,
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
    handleToggleElevationChart,
  };
};
