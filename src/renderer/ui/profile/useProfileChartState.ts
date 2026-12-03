import type { MouseEvent, PointerEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useUiStore } from '@renderer/state/UiStore';
import { useElementSize } from '@renderer/ui/common/useElementSize';
import type { ProfilePoint } from '@renderer/util/ProfileMath';
import { sampleProfileAt } from '@renderer/util/ProfileMath';
import { buildChartGeometry } from './ProfileChartGeometry';

export const useProfileChartState = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { width, height } = useElementSize(containerRef);
  const profile = useRouteStore((state) => state.profile);
  const times = useRouteStore((state) => state.times);
  const waypointDistances = useRouteStore((state) => state.waypointDistances);
  const departure = useRouteStore((state) => state.departure);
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
    } else {
      flythrough.enter(distance);
    }
  };

  const departureTime = new Date(departure).getTime();
  const hoverEta = hover && Number.isFinite(departureTime) ? new Date(departureTime + hover.elapsed * 1000) : null;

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
