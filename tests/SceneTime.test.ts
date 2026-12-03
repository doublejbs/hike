import { describe, expect, it } from 'vitest';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { computeSceneDate, findForecastHour, hasSignificantSunChange } from '@renderer/util/SceneTime';
import { chooseSamplingZoom, collectTileKeys, computePathBounds, expandBounds } from '@renderer/util/TileCover';

const createHour = (time: string, overrides: Partial<WeatherHour> = {}): WeatherHour => ({
  time,
  temperature: 10,
  apparentTemperature: 8,
  windSpeed: 2,
  windGust: 4,
  windDirection: 180,
  precipitationProbability: 0,
  precipitation: 0,
  cloudCover: 20,
  weatherCode: 1,
  ...overrides,
});

const HOURS = [
  createHour('2026-06-21T00:00:00Z', { weatherCode: 0 }),
  createHour('2026-06-21T01:00:00Z', { weatherCode: 61 }),
  createHour('2026-06-21T02:00:00Z', { weatherCode: 71 }),
];

describe('SceneTime', () => {
  it('출발 시각에 경과 시간(초)을 더한 장면 시각을 만든다', () => {
    expect(computeSceneDate('2026-06-21T00:00:00.000Z', 3600)?.toISOString()).toBe('2026-06-21T01:00:00.000Z');
    expect(computeSceneDate('2026-06-21T00:00:00.000Z', 0)?.toISOString()).toBe('2026-06-21T00:00:00.000Z');
  });

  it('출발 시각이나 경과 시간이 잘못되면 null이다', () => {
    expect(computeSceneDate('잘못된 값', 100)).toBeNull();
    expect(computeSceneDate('2026-06-21T00:00:00.000Z', Number.NaN)).toBeNull();
  });

  it('장면 시각이 속한 예보 시간대(정시부터 1시간)를 찾는다', () => {
    expect(findForecastHour(HOURS, new Date('2026-06-21T01:30:00Z'))?.weatherCode).toBe(61);
    expect(findForecastHour(HOURS, new Date('2026-06-21T02:00:00Z'))?.weatherCode).toBe(71);
    expect(findForecastHour(HOURS, new Date('2026-06-21T00:00:00Z'))?.weatherCode).toBe(0);
    expect(findForecastHour(HOURS, new Date('2026-06-21T02:59:59Z'))?.weatherCode).toBe(71);
  });

  it('예보 범위 밖이면 null이다', () => {
    expect(findForecastHour(HOURS, new Date('2026-06-20T23:59:59Z'))).toBeNull();
    expect(findForecastHour(HOURS, new Date('2026-06-21T03:00:00Z'))).toBeNull();
    expect(findForecastHour([], new Date('2026-06-21T01:00:00Z'))).toBeNull();
  });

  it('태양 고도·방위 변화가 의미 있을 때만 갱신이 필요하다고 본다', () => {
    const base = { altitude: 20, azimuth: 120 };

    expect(hasSignificantSunChange(null, base)).toBe(true);
    expect(hasSignificantSunChange(base, base)).toBe(false);
    expect(hasSignificantSunChange(base, { altitude: 20.1, azimuth: 120.3 })).toBe(false);
    expect(hasSignificantSunChange(base, { altitude: 20.4, azimuth: 120 })).toBe(true);
    expect(hasSignificantSunChange(base, { altitude: 20, azimuth: 121.5 })).toBe(true);
  });

  it('방위 변화는 0°/360° 경계를 넘어 짧은 쪽으로 잰다', () => {
    expect(hasSignificantSunChange({ altitude: -30, azimuth: 359.8 }, { altitude: -30, azimuth: 0.2 })).toBe(false);
    expect(hasSignificantSunChange({ altitude: -30, azimuth: 359 }, { altitude: -30, azimuth: 1 })).toBe(true);
  });
});

describe('TileCover', () => {
  const PATH = [
    { lng: 127.0, lat: 37.0 },
    { lng: 127.01, lat: 37.005 },
    { lng: 127.004, lat: 37.012 },
  ];

  it('경로를 감싸는 경계 상자를 구하고, 빈 경로면 null이다', () => {
    expect(computePathBounds(PATH)).toEqual({ south: 37.0, west: 127.0, north: 37.012, east: 127.01 });
    expect(computePathBounds([])).toBeNull();
  });

  it('경계 상자를 미터 단위로 넓힌다 (경도 폭은 위도에 따라 커진다)', () => {
    const bounds = { south: 37, west: 127, north: 37.01, east: 127.01 };
    const expanded = expandBounds(bounds, 300);
    const latDelta = bounds.south - expanded.south;
    const lngDelta = bounds.west - expanded.west;

    expect(latDelta).toBeGreaterThan(0.0026);
    expect(latDelta).toBeLessThan(0.0028);
    expect(lngDelta).toBeGreaterThan(latDelta);
    expect(expanded.north - bounds.north).toBeCloseTo(latDelta, 6);
    expect(expanded.east - bounds.east).toBeCloseTo(lngDelta, 6);
  });

  it('지점들이 걸친 타일을 중복 없이 모은다', () => {
    const keys = collectTileKeys([...PATH, PATH[0]!], 15);
    const unique = new Set(keys.map((key) => `${key.z}/${key.x}/${key.y}`));

    expect(keys.length).toBe(unique.size);
    expect(keys.every((key) => key.z === 15)).toBe(true);
    expect(collectTileKeys([], 15)).toEqual([]);
  });

  it('타일 상한 안에서 가장 큰 줌을 고르고, 모두 넘으면 가장 작은 줌을 고른다', () => {
    const zooms = [16, 15, 14, 13];
    const highest = chooseSamplingZoom(PATH, zooms, 64);

    expect(highest).toBe(16);
    expect(collectTileKeys(PATH, highest).length).toBeLessThanOrEqual(64);

    const tight = chooseSamplingZoom(PATH, zooms, 1);

    expect(collectTileKeys(PATH, tight).length <= 1 || tight === 13).toBe(true);
    expect(chooseSamplingZoom(PATH, zooms, 0)).toBe(13);
  });
});
