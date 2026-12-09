import type { ChangeEvent } from 'react';
import { useMemo } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { rateDifficulty } from '@shared/domain/route/DifficultyRater';
import { startFlythrough } from '@renderer/service/FlythroughLauncher';
import { setEditing } from '@renderer/service/RouteService';
import { selectCanStartRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { fromLocalInputValue, toLocalInputValue } from '@renderer/util/DateInput';
import { useRouteScheduleState } from '@renderer/ui/route/useRouteScheduleState';
import { isMultiDayTimetable } from '@renderer/util/RouteSchedule';

export const useRouteTabState = () => {
  const mountain = useExploreStore((state) => state.mountain);
  // 등산로 그래프가 있으면 산을 고르지 않아도 켤 수 있다 — 켜면 산을 자동으로 고른다 (F26)
  const canStartRoute = useExploreStore(selectCanStartRoute);
  const route = useRouteStore();
  const { isAvailable: canUseFlythrough } = usePaidFeature(PaidFeature.FLYTHROUGH);
  const { isAvailable: canUseWeather } = usePaidFeature(PaidFeature.WEATHER);
  // 경로 탭 안에서는 일정을 한 번만 계산해 시간표 섹션·일조 카드에 내린다.
  // 일조 카드는 시간표를 쓸 수 있으면 시간표의 전체 소요 시간(휴식·머묾 포함)을 쓴다 (F27-C)
  const { isTimetableAvailable, schedule } = useRouteScheduleState();
  const { stats, maxSacScale, departure } = route;

  const difficulty = useMemo(
    () => (stats && stats.distance > 0 ? rateDifficulty({ distance: stats.distance, ascent: stats.ascent, maxSacScale }) : null),
    [stats, maxSacScale],
  );

  const handleNameChange = (event: ChangeEvent<HTMLInputElement>) => {
    route.setPlanMeta({ name: event.target.value });
  };

  const handleMemoChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    route.setPlanMeta({ memo: event.target.value });
  };

  const handleDepartureChange = (event: ChangeEvent<HTMLInputElement>) => {
    const iso = fromLocalInputValue(event.target.value);

    if (iso) {
      route.setPlanMeta({ departure: iso });
    }
  };

  const handleToggleEditing = () => {
    setEditing(!route.isEditing);
  };

  const handleStartFlythrough = () => {
    startFlythrough();
  };

  return {
    mountain,
    canStartRoute,
    route,
    difficulty,
    schedule,
    isTimetableAvailable,
    daylight: schedule.daylight,
    daylightIncludesBreaks: schedule.timetable !== null,
    // 숙박이 있으면 일조 카드는 1일차 기준이다 (F30)
    daylightIsFirstDayBasis: isMultiDayTimetable(schedule.timetable),
    canUseFlythrough,
    canUseWeather,
    departureInput: toLocalInputValue(departure),
    handleNameChange,
    handleMemoChange,
    handleDepartureChange,
    handleToggleEditing,
    handleStartFlythrough,
  };
};
