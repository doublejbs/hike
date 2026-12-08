import type { MouseEvent, PointerEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { isFeatureAvailable } from '@renderer/cloud/SubscriptionService';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useUiStore } from '@renderer/state/UiStore';
import { useElementSize } from '@renderer/ui/common/useElementSize';
import { useRouteScheduleState } from '@renderer/ui/route/useRouteScheduleState';
import type { ProfilePoint } from '@renderer/util/ProfileMath';
import { sampleProfileAt } from '@renderer/util/ProfileMath';
import { resolveRouteElapsed } from '@renderer/util/RouteSchedule';
import { buildChartGeometry } from './ProfileChartGeometry';

export const useProfileChartState = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { width, height } = useElementSize(containerRef);
  const profile = useRouteStore((state) => state.profile);
  const times = useRouteStore((state) => state.times);
  const waypointDistances = useRouteStore((state) => state.waypointDistances);
  const departure = useRouteStore((state) => state.departure);
  const { timetable } = useRouteScheduleState().schedule;
  const setHoverDistance = useUiStore((state) => state.setHoverDistance);
  const [hover, setHover] = useState<ProfilePoint | null>(null);
  const geometry = useMemo(() => buildChartGeometry(profile, width, height), [profile, width, height]);

  const readDistance = (event: MouseEvent<SVGRectElement>): number | null => {
    if (!geometry) {
      return null;
    }

    const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();

    return rect ? geometry.toDistance(event.clientX - rect.left) : null;
  };

  const handlePointerMove = (event: PointerEvent<SVGRectElement>) => {
    const distance = readDistance(event);

    if (distance === null) {
      return;
    }

    setHover(sampleProfileAt(profile, times, distance));
    setHoverDistance(distance);
  };

  const handlePointerLeave = () => {
    setHover(null);
    setHoverDistance(null);
  };

  /** 클릭한 위치로 가상 등산을 이동한다 (꺼져 있으면 일시정지 상태로 시작) */
  const handleClick = (event: MouseEvent<SVGRectElement>) => {
    const distance = readDistance(event);

    if (distance === null) {
      return;
    }

    const flythrough = useFlythroughStore.getState();

    if (flythrough.isActive) {
      flythrough.setDistance(distance);
    } else if (isFeatureAvailable(PaidFeature.FLYTHROUGH)) {
      // 새로 시작할 때만 구독을 확인한다 (실행 중인 가상 등산의 이동은 막지 않는다). 잠겨 있으면 차트 클릭은 아무것도 하지 않는다
      flythrough.enter(distance);
    }
  };

  const departureTime = new Date(departure).getTime();
  // 가상 등산 HUD와 같은 기준 — 시간표를 쓸 수 있으면 휴식·머묾 포함 경과 (F27-C)
  const hoverElapsed = hover
    ? resolveRouteElapsed({ timetable, profile, times, waypointDistances, distance: hover.distance })
    : null;
  const hoverEta =
    hoverElapsed !== null && Number.isFinite(departureTime) ? new Date(departureTime + hoverElapsed * 1000) : null;

  return {
    containerRef,
    geometry,
    hover,
    hoverEta,
    waypointDistances,
    handlePointerMove,
    handlePointerLeave,
    handleClick,
  };
};
