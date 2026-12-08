import { useMemo } from 'react';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { usePaidFeature } from '@renderer/ui/billing/usePaidFeature';
import { useRouteScheduleState } from '@renderer/ui/route/useRouteScheduleState';

export const WIND_CAUTION_MS = 10;
export const PRECIP_CAUTION_PERCENT = 60;
export const COLD_CAUTION_CELSIUS = -10;

interface WeatherCaution {
  key: string;
  title: string;
  detail: string;
}

const HOUR_MS = 3600 * 1000;

const describeHours = (hours: WeatherHour[]): string => {
  const first = hours[0];
  const last = hours.at(-1);

  if (!first || !last) {
    return '';
  }

  const format = (iso: string) => {
    const date = new Date(iso);

    return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}시`;
  };

  return hours.length === 1 ? format(first.time) : `${format(first.time)}–${format(last.time)}`;
};

/** 48시간 예보 + 계획 산행 시간대 강조 + 주의 조건. isAvailable이 false면 탭은 Plus 잠금을 보인다 */
export const useWeatherTabState = () => {
  const { isAvailable } = usePaidFeature(PaidFeature.WEATHER);
  const weather = useExploreStore((state) => state.weather);
  const weatherState = useExploreStore((state) => state.weatherState);
  const mountain = useExploreStore((state) => state.mountain);
  const departure = useRouteStore((state) => state.departure);
  // 산행 시간대 창은 일조 카드와 같은 소요 시간을 쓴다 — 시간표를 쓸 수 있으면 휴식·머묾 포함 (F27-C)
  const { durationSeconds } = useRouteScheduleState().schedule;

  const forecast = useMemo(() => {
    const hours = weather?.hours ?? [];
    const start = new Date(departure).getTime();
    const end = start + durationSeconds * 1000;
    const hasWindow = durationSeconds > 0 && Number.isFinite(start);
    // 해당 시각이 [출발, 도착] 구간과 겹치는 1시간 칸
    const isInWindow = (hour: WeatherHour): boolean => {
      const time = new Date(hour.time).getTime();

      return hasWindow && time + HOUR_MS > start && time < end;
    };
    const windowHours = hours.filter(isInWindow);
    const scopeHours = windowHours.length > 0 ? windowHours : hours;
    const scopeLabel = windowHours.length > 0 ? '산행 시간대' : '48시간 예보';
    const cautions: WeatherCaution[] = [];
    const windy = scopeHours.filter((hour) => hour.windSpeed >= WIND_CAUTION_MS || hour.windGust >= WIND_CAUTION_MS * 1.5);
    const wet = scopeHours.filter((hour) => hour.precipitationProbability >= PRECIP_CAUTION_PERCENT);
    const cold = scopeHours.filter((hour) => hour.apparentTemperature <= COLD_CAUTION_CELSIUS);

    if (windy.length > 0) {
      const peak = Math.max(...windy.map((hour) => hour.windGust));

      cautions.push({
        key: 'wind',
        title: `강풍 — 최대 돌풍 ${peak.toFixed(1)} m/s`,
        detail: `${scopeLabel} 중 ${describeHours(windy)}. 능선·정상부 체류를 줄이세요.`,
      });
    }

    if (wet.length > 0) {
      const peak = Math.max(...wet.map((hour) => hour.precipitationProbability));

      cautions.push({
        key: 'precip',
        title: `강수 가능성 높음 — 최대 ${Math.round(peak)}%`,
        detail: `${scopeLabel} 중 ${describeHours(wet)}. 바위 구간이 미끄러울 수 있습니다.`,
      });
    }

    if (cold.length > 0) {
      const lowest = Math.min(...cold.map((hour) => hour.apparentTemperature));

      cautions.push({
        key: 'cold',
        title: `혹한 — 체감 ${lowest.toFixed(0)}°C`,
        detail: `${scopeLabel} 중 ${describeHours(cold)}. 방한·방풍 장비를 준비하세요.`,
      });
    }

    const now = Date.now();
    const current = hours.find((hour) => new Date(hour.time).getTime() + HOUR_MS > now) ?? hours[0] ?? null;

    return { weather, weatherState, mountain, hours, current, cautions, isInWindow, hasWindowOverlap: windowHours.length > 0, scopeLabel };
  }, [weather, weatherState, mountain, departure, durationSeconds]);

  return { isAvailable, ...forecast };
};
