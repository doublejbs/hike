import { useMemo } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { computeRouteSchedule } from '@renderer/util/RouteSchedule';

/**
 * 경로 일정 (F27): 시간표(잠김·분석 중이면 null)와 일조 카드·가상 등산 HUD·기상 탭·프로파일이 쓸 예상 소요 시간.
 * 시간표를 쓸 수 있는 계정이면 Tobler 이동 시간 대신 시간표의 소요 시간(숙박이 있으면 1일차 — F30)을 쓴다.
 * 경로 탭(인스펙터)·지도 HUD·프로파일 도크가 함께 쓰므로 ui/route에 둔다 — 경로 탭 안에서는 한 번만 부르고 props로 내린다
 */
export const useRouteScheduleState = () => {
  const { isAvailable: isTimetableAvailable } = usePaidFeature(PaidFeature.TIMETABLE);
  const { isAvailable: isMultiDayAvailable } = usePaidFeature(PaidFeature.MULTI_DAY);
  const mountain = useExploreStore((state) => state.mountain);
  const stats = useRouteStore((state) => state.stats);
  const legStats = useRouteStore((state) => state.legStats);
  const waypointCount = useRouteStore((state) => state.waypoints.length);
  const analysisState = useRouteStore((state) => state.analysisState);
  const departure = useRouteStore((state) => state.departure);
  const settings = useRouteStore((state) => state.timetable);

  const schedule = useMemo(
    () =>
      computeRouteSchedule({
        mountain,
        stats,
        legStats,
        waypointCount,
        analysisState,
        departure,
        settings,
        isTimetableAvailable,
        isMultiDayAvailable,
      }),
    [
      mountain,
      stats,
      legStats,
      waypointCount,
      analysisState,
      departure,
      settings,
      isTimetableAvailable,
      isMultiDayAvailable,
    ],
  );

  return { isTimetableAvailable, isMultiDayAvailable, schedule };
};
