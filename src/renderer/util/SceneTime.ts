import type { SunPosition } from '@shared/model/SceneLighting';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { shortestAngleDelta } from './GeoExtra';

const MS_PER_SECOND = 1000;
/** 시간별 예보 한 칸의 길이 (ms) */
const FORECAST_SLOT_MS = 60 * 60 * MS_PER_SECOND;

/** 이만큼 이상 태양 고도가 바뀌어야 조명을 다시 적용한다 (°) */
export const SUN_ALTITUDE_THRESHOLD = 0.25;
/** 이만큼 이상 태양 방위가 바뀌어야 조명을 다시 적용한다 (°) */
export const SUN_AZIMUTH_THRESHOLD = 1;

/** 출발 시각(ISO) + 경과 시간(초) = 장면 시각. 값이 잘못되면 null */
export const computeSceneDate = (departureIso: string, elapsedSeconds: number): Date | null => {
  const departure = new Date(departureIso).getTime();

  if (!Number.isFinite(departure) || !Number.isFinite(elapsedSeconds)) {
    return null;
  }

  return new Date(departure + elapsedSeconds * MS_PER_SECOND);
};

/** 장면 시각이 속한 예보 칸 [정시, 정시 + 1시간). 예보 범위 밖이면 null (hours는 시간순) */
export const findForecastHour = (hours: WeatherHour[], date: Date): WeatherHour | null => {
  const target = date.getTime();

  if (!Number.isFinite(target)) {
    return null;
  }

  let low = 0;
  let high = hours.length - 1;
  let found: WeatherHour | null = null;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const hour = hours[middle];
    const start = hour ? new Date(hour.time).getTime() : Number.NaN;

    if (!hour || !Number.isFinite(start)) {
      return null;
    }

    if (start <= target) {
      found = hour;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  if (!found) {
    return null;
  }

  return target < new Date(found.time).getTime() + FORECAST_SLOT_MS ? found : null;
};

/** 이전 적용값 대비 태양 위치 변화가 눈에 띌 만큼인지 (스로틀 판단) */
export const hasSignificantSunChange = (previous: SunPosition | null, next: SunPosition): boolean => {
  if (!previous) {
    return true;
  }

  const altitudeDelta = Math.abs(next.altitude - previous.altitude);
  const azimuthDelta = Math.abs(shortestAngleDelta(previous.azimuth, next.azimuth));

  return altitudeDelta >= SUN_ALTITUDE_THRESHOLD || azimuthDelta >= SUN_AZIMUTH_THRESHOLD;
};
