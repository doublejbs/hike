import type { ChangeEvent } from 'react';
import { useMemo } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { rateDifficulty } from '@shared/domain/route/DifficultyRater';
import { planDaylightSafely } from '@shared/domain/sun/DaylightPlanner';
import { startFlythrough } from '@renderer/service/FlythroughLauncher';
import { setEditing } from '@renderer/service/RouteService';
import { selectCanEditRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { fromLocalInputValue, toLocalInputValue } from '@renderer/util/DateInput';

export const useRouteTabState = () => {
  const mountain = useExploreStore((state) => state.mountain);
  const canEditRoute = useExploreStore(selectCanEditRoute);
  const route = useRouteStore();
  const { isAvailable: canUseFlythrough } = usePaidFeature(PaidFeature.FLYTHROUGH);
  const { isAvailable: canUseWeather } = usePaidFeature(PaidFeature.WEATHER);
  const { stats, maxSacScale, departure } = route;

  const difficulty = useMemo(
    () => (stats && stats.distance > 0 ? rateDifficulty({ distance: stats.distance, ascent: stats.ascent, maxSacScale }) : null),
    [stats, maxSacScale],
  );

  const daylight = useMemo(() => {
    const departureDate = new Date(departure);

    if (!mountain || !stats || stats.distance <= 0) {
      return null;
    }

    // 출발 시각이 잘못됐거나 예상 도착 시각이 날짜 범위를 벗어나면 도메인이 null을 돌려준다
    return planDaylightSafely({ summit: mountain.summit, departure: departureDate, durationSeconds: stats.durationSeconds });
  }, [mountain, stats, departure]);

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
    canEditRoute,
    route,
    difficulty,
    daylight,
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
