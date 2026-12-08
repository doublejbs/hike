import { useMemo, useState } from 'react';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { HikingDevicePorts } from '@mobile/port/HikingDevicePorts';
import {
  describeLocationNotice,
  describeOffRouteBanner,
  describePlanSummaryStatus,
  describeProgressCard,
  describeSunsetBanner,
  resolveHikingBottomCard,
} from '@mobile/util/HikingDisplay';
import type { HikingBanner } from '@mobile/util/HikingDisplay';
import { useHikingMapControlsState } from './useHikingMapControlsState';
import { useHikingSessionState } from './useHikingSessionState';

/**
 * 계획 상세(현재 위치 화면) 조립: 세션(위치·진행률·이탈·일몰) + 지도 조작 + 카드·배너 문구 + 고도 그래프.
 * 하단 카드는 진행률이 있으면 진행 카드, 없으면 계획 요약 (docs/MobileSpec.md 14.1)
 */
export const useMobileHikingViewState = (plan: RoutePlan, ports: HikingDevicePorts) => {
  const hiking = useHikingSessionState(plan, ports);
  const controls = useHikingMapControlsState();
  const { session, sunset, nowMs, hasRoute, routeProfile, locationStatus, locationError, staleFixAgeMs } = hiking;
  // 고도 그래프 펼침 여부 — 화면 메모리에만 둔다 (docs/MobileSpec.md 12.9)
  const [isElevationChartOpen, setIsElevationChartOpen] = useState(true);
  const offRouteState = session.offRoute.state;
  const gpsAltitude = session.acceptedFix?.altitude ?? null;

  const card = useMemo(
    () => describeProgressCard({ progress: session.progress, sunset, nowMs, offRouteState, gpsAltitude }),
    [session.progress, sunset, nowMs, offRouteState, gpsAltitude],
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
  const bottomCard = resolveHikingBottomCard(session.progress);
  const summaryStatusText = describePlanSummaryStatus({ hasRoute, locationNotice });
  // 그래프는 경로 프로파일이 있으면(2점 이상) 위치가 없어도 보이고, 진행 지점은 진행률이 있을 때만 표시한다
  const distanceAlong = session.progress?.distanceAlong ?? null;
  const elevationChart =
    isElevationChartOpen && routeProfile !== null ? { profile: routeProfile, distanceAlong } : null;

  const handleToggleElevationChart = () => {
    setIsElevationChartOpen((isOpen) => !isOpen);
  };

  const mapViewState = useMemo(
    () => ({
      fix: session.latestFix,
      heading: session.heading,
      isFollowing: controls.isFollowing,
      isHeadingUp: controls.isHeadingUp,
      viewMode: controls.viewMode,
    }),
    [session.latestFix, session.heading, controls.isFollowing, controls.isHeadingUp, controls.viewMode],
  );

  return {
    card,
    bottomCard,
    summaryStatusText,
    hasElevationChart: routeProfile !== null,
    isElevationChartOpen,
    elevationChart,
    banners,
    locationNotice,
    mapViewState,
    viewModeButton: controls.viewModeButton,
    hasFix: session.latestFix !== null,
    thresholdMeters: hiking.thresholdMeters,
    handleRetryPermission: hiking.handleRetryPermission,
    handleSelectThreshold: hiking.handleSelectThreshold,
    handleUserPan: controls.handleUserPan,
    handleFollowMe: controls.handleFollowMe,
    handleToggleHeadingUp: controls.handleToggleHeadingUp,
    handleToggleViewMode: controls.handleToggleViewMode,
    handleToggleElevationChart,
  };
};
