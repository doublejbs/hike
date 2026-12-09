import { useEffect } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { SunPosition } from '@shared/model/SceneLighting';
import type { Timetable } from '@shared/model/Timetable';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { computeSunPosition } from '@shared/domain/scene/SunPosition';
import { resolveWeatherEffect } from '@shared/domain/scene/WeatherEffect';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { NO_WEATHER_EFFECT, useSceneStore } from '@renderer/state/SceneStore';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { sampleProfileAt } from '@renderer/util/ProfileMath';
import type { ScheduleTimetableInput } from '@renderer/util/RouteSchedule';
import { buildScheduleTimetable, resolveRouteElapsed } from '@renderer/util/RouteSchedule';
import { computeSceneDate, findForecastHour, hasSignificantSunChange } from '@renderer/util/SceneTime';

const selectCanUseTimetable = selectCanUseFeature(PaidFeature.TIMETABLE);
const selectCanUseMultiDay = selectCanUseFeature(PaidFeature.MULTI_DAY);

const isSameTimetableInput = (left: ScheduleTimetableInput, right: ScheduleTimetableInput): boolean =>
  left.legStats === right.legStats &&
  left.waypointCount === right.waypointCount &&
  left.analysisState === right.analysisState &&
  left.departure === right.departure &&
  left.settings === right.settings &&
  left.isTimetableAvailable === right.isTimetableAvailable &&
  left.isMultiDayAvailable === right.isMultiDayAvailable;

/**
 * 가상 등산 중 `출발 시각 + 현재 지점까지의 예상 경과 시간`의 태양 위치·예보 칸을 SceneStore에 기록한다.
 * 경과는 HUD와 같은 기준이다 — 시간표를 쓸 수 있는 계정이면 시간표(휴식·머묾 포함, 숙박 지점에서는 다음 날 아침으로 넘어간다 — F30),
 * 잠김이면 Tobler 경과 (F27-C).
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
    // 진행 거리는 프레임마다 바뀌지만 시간표 입력은 드물게 바뀌므로 같은 입력이면 다시 계산하지 않는다
    let lastTimetableInput: ScheduleTimetableInput | null = null;
    let lastTimetable: Timetable | null = null;

    const readTimetable = (input: ScheduleTimetableInput): Timetable | null => {
      if (!lastTimetableInput || !isSameTimetableInput(lastTimetableInput, input)) {
        lastTimetableInput = input;
        lastTimetable = buildScheduleTimetable(input);
      }

      return lastTimetable;
    };

    const handleChange = () => {
      const { distance } = useFlythroughStore.getState();
      const route = useRouteStore.getState();
      const { profile, times, waypointDistances, departure } = route;
      const { weather } = useExploreStore.getState();
      const timetable = readTimetable({
        legStats: route.legStats,
        waypointCount: route.waypoints.length,
        analysisState: route.analysisState,
        departure,
        settings: route.timetable,
        isTimetableAvailable: selectCanUseTimetable(useSubscriptionStore.getState()),
        isMultiDayAvailable: selectCanUseMultiDay(useSubscriptionStore.getState()),
      });
      const sample = sampleProfileAt(profile, times, distance);
      const elapsed = resolveRouteElapsed({ timetable, profile, times, waypointDistances, distance });
      const date = sample && elapsed !== null ? computeSceneDate(departure, elapsed) : null;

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
      useSubscriptionStore.subscribe(handleChange),
    ];

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [isActive]);
};
