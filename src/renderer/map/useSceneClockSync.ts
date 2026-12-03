import { useEffect } from 'react';
import type { SunPosition } from '@shared/model/SceneLighting';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { computeSunPosition } from '@shared/domain/scene/SunPosition';
import { resolveWeatherEffect } from '@shared/domain/scene/WeatherEffect';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { NO_WEATHER_EFFECT, useSceneStore } from '@renderer/state/SceneStore';
import { sampleProfileAt } from '@renderer/util/ProfileMath';
import { computeSceneDate, findForecastHour, hasSignificantSunChange } from '@renderer/util/SceneTime';

/**
 * 가상 등산 중 `출발 시각 + 현재 지점까지의 예상 경과 시간`의 태양 위치·예보 칸을 SceneStore에 기록한다.
 * 진행 거리는 프레임마다 바뀌므로 React 렌더 없이 스토어를 구독하고,
 * 태양 위치 변화가 의미 있을 때·예보 칸이 바뀔 때만 스토어를 갱신한다(스로틀).
 */
export const useSceneClockSync = (): void => {
  const isActive = useFlythroughStore((state) => state.isActive);

  useEffect(() => {
    const scene = useSceneStore.getState();

    if (!isActive) {
      scene.resetClock();

      return undefined;
    }

    let lastSun: SunPosition | null = null;
    let lastHour: WeatherHour | null | undefined;

    const handleChange = () => {
      const { distance } = useFlythroughStore.getState();
      const { profile, times, departure } = useRouteStore.getState();
      const { weather } = useExploreStore.getState();
      const sample = sampleProfileAt(profile, times, distance);
      const date = sample ? computeSceneDate(departure, sample.elapsed) : null;

      if (!sample || !date) {
        if (lastSun !== null || lastHour !== null) {
          lastSun = null;
          lastHour = null;
          scene.resetClock();
        }

        return;
      }

      const sun = computeSunPosition(sample.point, date);
      const hour = weather ? findForecastHour(weather.hours, date) : null;
      const isSunChanged = hasSignificantSunChange(lastSun, sun);
      const isHourChanged = hour !== lastHour;

      if (!isSunChanged && !isHourChanged) {
        return;
      }

      if (isSunChanged) {
        lastSun = sun;
        scene.setClock({ sun });
      }

      if (isHourChanged) {
        lastHour = hour;
        scene.setClock({
          forecastHour: hour,
          weatherEffect: hour ? resolveWeatherEffect(hour) : NO_WEATHER_EFFECT,
        });
      }
    };

    handleChange();

    const unsubscribers = [
      useFlythroughStore.subscribe(handleChange),
      useRouteStore.subscribe(handleChange),
      useExploreStore.subscribe(handleChange),
    ];

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [isActive]);
};
