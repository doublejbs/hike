import type { GeoPoint } from '../model/GeoPoint';
import type { WeatherForecast, WeatherHour } from '../model/WeatherForecast';
import type { CachePort } from '../port/CachePort';
import type { ClockPort } from '../port/ClockPort';
import type { HttpPort } from '../port/HttpPort';
import { InFlightRegistry } from '../util/InFlightRegistry';
import { isRecord } from '../util/TypeGuard';
import { OPEN_METEO_URL } from './DataEndpoints';

const HOURLY_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'precipitation_probability',
  'precipitation',
  'cloud_cover',
  'weather_code',
];
const FORECAST_HOURS = 48;
const CACHE_MAX_AGE_MS = 30 * 60 * 1000;
/** 캐시 키와 요청에 같이 쓰는 좌표 자릿수 (약 1 km 칸 — 예보 모델 격자보다 촘촘하다) */
const COORDINATE_DIGITS = 2;
const FETCH_ERROR_MESSAGE = '기상 예보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';

const roundTo = (value: number, digits: number): number => {
  const factor = 10 ** digits;

  return Math.round(value * factor) / factor;
};

const readSeries = (hourly: Record<string, unknown>, field: string): unknown[] => {
  const series = hourly[field];

  return Array.isArray(series) ? series : [];
};

const readNumber = (series: unknown[], index: number): number | null => {
  const value = series[index];

  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

/** Open-Meteo 시각(`2026-12-02T13:00`, timezone=UTC)을 'Z'가 붙은 ISO 문자열로 바꾼다 */
const toIsoUtc = (time: string): string | null => {
  const date = new Date(time.endsWith('Z') ? time : `${time}Z`);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const parseForecast = (json: unknown, fetchedAt: string): WeatherForecast => {
  if (!isRecord(json) || !isRecord(json.hourly)) {
    throw new Error(FETCH_ERROR_MESSAGE);
  }

  const hourly = json.hourly;
  const times = readSeries(hourly, 'time');
  const [
    temperature,
    apparent,
    windSpeed,
    windGust,
    windDirection,
    probability,
    precipitation,
    cloudCover,
    code,
  ] = HOURLY_FIELDS.map((field) => readSeries(hourly, field));
  const hours: WeatherHour[] = [];

  times.forEach((rawTime, index) => {
    const time = typeof rawTime === 'string' ? toIsoUtc(rawTime) : null;
    const temperatureValue = readNumber(temperature ?? [], index);

    // 기온이 없는 시각은 예보로서 의미가 없으므로 제외한다
    if (time === null || temperatureValue === null) {
      return;
    }

    hours.push({
      time,
      temperature: temperatureValue,
      apparentTemperature: readNumber(apparent ?? [], index) ?? temperatureValue,
      windSpeed: readNumber(windSpeed ?? [], index) ?? 0,
      windGust: readNumber(windGust ?? [], index) ?? 0,
      windDirection: readNumber(windDirection ?? [], index) ?? 0,
      precipitationProbability: readNumber(probability ?? [], index) ?? 0,
      precipitation: readNumber(precipitation ?? [], index) ?? 0,
      cloudCover: readNumber(cloudCover ?? [], index) ?? 0,
      weatherCode: readNumber(code ?? [], index) ?? 0,
    });
  });

  if (hours.length === 0) {
    throw new Error(FETCH_ERROR_MESSAGE);
  }

  return {
    elevation: typeof json.elevation === 'number' ? json.elevation : 0,
    hours: hours.slice(0, FORECAST_HOURS),
    fetchedAt,
  };
};

const isWeatherHour = (value: unknown): value is WeatherHour =>
  isRecord(value) &&
  typeof value.time === 'string' &&
  [
    value.temperature,
    value.apparentTemperature,
    value.windSpeed,
    value.windGust,
    value.windDirection,
    value.precipitationProbability,
    value.precipitation,
    value.cloudCover,
    value.weatherCode,
  ].every((field) => typeof field === 'number');

/** 캐시에서 읽은 값이 WeatherForecast 형식인지 확인한다 */
const isWeatherForecast = (value: unknown): value is WeatherForecast =>
  isRecord(value) &&
  typeof value.elevation === 'number' &&
  typeof value.fetchedAt === 'string' &&
  Array.isArray(value.hours) &&
  value.hours.every(isWeatherHour);

/** 캐시 키와 요청에 함께 쓰는 정규화된 조회 값 */
interface WeatherQuery {
  lat: number;
  lng: number;
  /** 1 m 반올림. 없으면 Open-Meteo가 DEM 고도를 쓴다 */
  elevation: number | undefined;
}

interface WeatherServiceOptions {
  http: HttpPort;
  cache: CachePort;
  clock: ClockPort;
}

/** Open-Meteo 48시간 시간별 예보 (캐시 30분) */
export class WeatherService {
  private readonly http: HttpPort;

  private readonly cache: CachePort;

  private readonly clock: ClockPort;

  /** 같은 지점의 동시 요청은 하나로 합친다 */
  private readonly inFlight = new InFlightRegistry<WeatherForecast>();

  constructor({ http, cache, clock }: WeatherServiceOptions) {
    this.http = http;
    this.cache = cache;
    this.clock = clock;
  }

  /**
   * point·elevation은 validateGeoPoint·validateOptionalElevation으로 검증된 값.
   * 캐시 키와 요청이 같은 값(좌표 소수 2자리, 고도 1 m 반올림)을 쓰므로 같은 키에는 항상 같은 요청의 예보가 담긴다.
   */
  fetchWeather = async (point: GeoPoint, elevation?: number): Promise<WeatherForecast> => {
    const query: WeatherQuery = {
      lat: roundTo(point.lat, COORDINATE_DIGITS),
      lng: roundTo(point.lng, COORDINATE_DIGITS),
      elevation: elevation === undefined ? undefined : Math.round(elevation),
    };
    const cacheKey = `weather:${query.lat},${query.lng},${query.elevation ?? 'auto'}`;

    return this.inFlight.run(cacheKey, async () => this.loadWeather(query, cacheKey));
  };

  private loadWeather = async (query: WeatherQuery, cacheKey: string): Promise<WeatherForecast> => {
    const cached = await this.cache.read(cacheKey, CACHE_MAX_AGE_MS, isWeatherForecast);

    if (cached) {
      return cached;
    }

    const params = new URLSearchParams({
      latitude: String(query.lat),
      longitude: String(query.lng),
      hourly: HOURLY_FIELDS.join(','),
      wind_speed_unit: 'ms',
      timezone: 'UTC',
      forecast_hours: String(FORECAST_HOURS),
    });

    if (query.elevation !== undefined) {
      params.set('elevation', String(query.elevation));
    }

    let json: unknown;

    try {
      json = await this.http.fetchJson(`${OPEN_METEO_URL}?${params.toString()}`);
    } catch {
      throw new Error(FETCH_ERROR_MESSAGE);
    }

    const forecast = parseForecast(json, new Date(this.clock.now()).toISOString());

    await this.cache.write(cacheKey, forecast, CACHE_MAX_AGE_MS);

    return forecast;
  };
}
