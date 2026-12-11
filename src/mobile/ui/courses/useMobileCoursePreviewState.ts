import type { ChangeEvent, RefObject } from 'react';
import { useEffect, useMemo, useState } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { FlythroughController } from '@renderer/map/FlythroughController';
import { FlythroughMode } from '@renderer/model/FlythroughMode';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { trackEvent } from '@renderer/analytics/AnalyticsService';
import { AnalyticsEvent } from '@renderer/analytics/AnalyticsEvent';
import { applyMobileTerrain, createMobileMap, showMobileRoute } from '@mobile/map/MobileMapSetup';
import { MobileMapViewMode } from '@mobile/model/MobileMapViewMode';
import { resolveMapViewModeCamera, TERRAIN_3D_MAX_PITCH, TERRAIN_3D_PITCH } from '@mobile/util/MapViewModeCamera';
import { computePathBounds } from '@mobile/util/MobilePlanDetail';
import {
  buildCourseFlythroughRoute,
  describeCourseStats,
  fromSliderValue,
  toSliderValue,
} from '@mobile/util/MobileCoursePreview';

/** 가상 등산 중 최대 기울기 (조감 시점이 넉넉히 기울도록 — 웹 지도와 같다) */
const FLYTHROUGH_MAX_PITCH = 85;
/** 경로 맞춤 여백 (px): 위는 머리, 아래는 시트 */
const FIT_PADDING = { top: 120, bottom: 300, left: 40, right: 40 };

/**
 * 앱 코스 미리 보기 (docs/MobileSpec.md 18): 3D 지형 지도에 코스를 그리고, "가상 등산"을 누르면
 * 웹과 같은 가상 등산 컨트롤러(조감 시점)로 경로를 따라 날아간다. 화면을 나가면 지도·재생 상태를 모두 정리한다
 */
export const useMobileCoursePreviewState = (course: FeaturedCourse, containerRef: RefObject<HTMLDivElement | null>) => {
  const [map, setMap] = useState<MaplibreMap | null>(null);
  const isFlying = useFlythroughStore((state) => state.isActive);
  const isPlaying = useFlythroughStore((state) => state.isPlaying);
  const distance = useFlythroughStore((state) => state.distance);
  const route = useMemo(() => buildCourseFlythroughRoute(course), [course]);
  const total = route.profile.at(-1)?.distance ?? 0;
  const statsText = useMemo(() => describeCourseStats(course), [course]);

  // 가상 등산 컨트롤러는 경로 스토어의 프로파일·누적 시간을 읽는다
  useEffect(() => {
    useRouteStore.setState({ path: course.plan.path, profile: route.profile, times: route.times });
    useFlythroughStore.getState().setMode(FlythroughMode.ORBIT);

    return () => {
      useFlythroughStore.getState().exit();
      useRouteStore.setState({ path: [], profile: [], times: [] });
    };
  }, [course, route]);

  useEffect(() => {
    const container = containerRef.current;

    if (container === null) {
      return undefined;
    }

    const camera = resolveMapViewModeCamera(MobileMapViewMode.TERRAIN_3D);
    const created = createMobileMap(container, course.plan.path, {
      attributionPosition: 'top-right',
      viewMode: MobileMapViewMode.TERRAIN_3D,
    });

    const handleLoad = () => {
      applyMobileTerrain(created, camera);
      showMobileRoute(created, course.plan.path);

      // 아래 시트에 가리지 않게 코스 전체를 다시 맞춘다
      const bounds = computePathBounds(course.plan.path);

      if (bounds !== null) {
        created.fitBounds(bounds, { padding: FIT_PADDING, pitch: camera.pitch, duration: 0 });
      }

      setMap(created);
    };

    created.once('load', handleLoad);

    return () => {
      setMap(null);
      created.remove();
    };
  }, [course, containerRef]);

  useEffect(() => {
    if (map === null || !isFlying) {
      return undefined;
    }

    map.setMaxPitch(FLYTHROUGH_MAX_PITCH);

    const controller = new FlythroughController(map);

    controller.start();

    return () => {
      controller.stop();

      try {
        const bounds = computePathBounds(course.plan.path);

        map.jumpTo({ pitch: Math.min(map.getPitch(), TERRAIN_3D_MAX_PITCH) });
        map.setMaxPitch(TERRAIN_3D_MAX_PITCH);

        // 끝나면 코스 전체가 보이게 돌아온다
        if (bounds !== null) {
          map.fitBounds(bounds, { padding: FIT_PADDING, pitch: TERRAIN_3D_PITCH, bearing: 0, duration: 800 });
        }
      } catch {
        // 지도가 먼저 제거됐으면 되돌릴 것이 없다
      }
    };
  }, [map, isFlying, course]);

  const handleStartFlythrough = () => {
    trackEvent(AnalyticsEvent.FLYTHROUGH_START, { courseId: course.id });

    const store = useFlythroughStore.getState();

    store.setMode(FlythroughMode.ORBIT);
    store.enter(0);
    store.setPlaying(true);
  };

  const handleTogglePlaying = () => {
    const store = useFlythroughStore.getState();

    // 끝까지 갔으면 처음부터 다시
    if (!store.isPlaying && store.distance >= total) {
      store.setDistance(0);
    }

    store.togglePlaying();
  };

  const handleSeek = (event: ChangeEvent<HTMLInputElement>) => {
    useFlythroughStore.getState().setDistance(fromSliderValue(Number(event.target.value), total));
  };

  const handleStopFlythrough = () => {
    useFlythroughStore.getState().exit();
  };

  return {
    statsText,
    isMapReady: map !== null,
    isFlying,
    isPlaying,
    sliderValue: toSliderValue(distance, total),
    handleStartFlythrough,
    handleTogglePlaying,
    handleSeek,
    handleStopFlythrough,
  };
};
