import type { ChangeEvent } from 'react';
import { useMemo } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { rateDifficulty } from '@shared/domain/route/DifficultyRater';
import { planDaylight } from '@shared/domain/sun/DaylightPlanner';
import { startFlythrough } from '@renderer/service/FlythroughLauncher';
import { setEditing } from '@renderer/service/RouteService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { fromLocalInputValue, toLocalInputValue } from '@renderer/util/DateInput';

export const useRouteTabState = () => {
  const mountain = useExploreStore((state) => state.mountain);
  const hasGraph = useExploreStore((state) => (state.graph?.nodes.size ?? 0) > 0);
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

    if (!mountain || !stats || stats.distance <= 0 || Number.isNaN(departureDate.getTime()) || !Number.isFinite(stats.durationSeconds)) {
      return null;
    }

    return planDaylight({ summit: mountain.summit, departure: departureDate, durationSeconds: stats.durationSeconds });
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
    hasGraph,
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
