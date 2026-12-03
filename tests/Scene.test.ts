import { describe, expect, it } from 'vitest';
import { computeDistance, computeDistanceToPath } from '@shared/domain/geo/GeoMath';
import { computeSceneLighting, resolveDayPhase } from '@shared/domain/scene/SceneLighting';
import { computeSunPosition } from '@shared/domain/scene/SunPosition';
import { buildTreeRing, isVegetationColor, scatterTreePoints } from '@shared/domain/scene/TreeScatter';
import { resolveWeatherEffect } from '@shared/domain/scene/WeatherEffect';
import { DayPhase } from '@shared/model/DayPhase';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';

const SEOUL = { lng: 126.9779, lat: 37.6584 };
const HEX = /^#[0-9a-f]{6}$/;

describe('SunPosition', () => {
  it('하지 남중 시 고도 약 75.8°, 방위는 정남 부근이다', () => {
    const sun = computeSunPosition(SEOUL, new Date('2026-06-21T03:33:00Z'));

    expect(sun.altitude).toBeGreaterThan(74.5);
    expect(sun.altitude).toBeLessThan(76.5);
    expect(sun.azimuth).toBeGreaterThan(165);
    expect(sun.azimuth).toBeLessThan(195);
  });

  it('동지 남중 고도는 약 29°다', () => {
    const sun = computeSunPosition(SEOUL, new Date('2026-12-21T03:30:00Z'));

    expect(sun.altitude).toBeGreaterThan(27.5);
    expect(sun.altitude).toBeLessThan(30.5);
  });

  it('하지 일출 직후 태양은 북동쪽 낮은 곳에, 일몰 직전에는 북서쪽에 있다', () => {
    const sunrise = computeSunPosition(SEOUL, new Date('2026-06-20T20:20:00Z'));
    const sunset = computeSunPosition(SEOUL, new Date('2026-06-21T10:50:00Z'));

    expect(sunrise.altitude).toBeGreaterThan(-1);
    expect(sunrise.altitude).toBeLessThan(4);
    expect(sunrise.azimuth).toBeGreaterThan(55);
    expect(sunrise.azimuth).toBeLessThan(66);
    expect(sunset.azimuth).toBeGreaterThan(294);
    expect(sunset.azimuth).toBeLessThan(305);
  });

  it('자정에는 지평선 아래이고 방위는 0 이상 360 미만이다', () => {
    const sun = computeSunPosition(SEOUL, new Date('2026-06-21T15:30:00Z'));

    expect(sun.altitude).toBeLessThan(-20);
    expect(sun.azimuth).toBeGreaterThanOrEqual(0);
    expect(sun.azimuth).toBeLessThan(360);
  });
});

describe('SceneLighting', () => {
  it('태양 고도로 시간대를 나눈다', () => {
    expect(resolveDayPhase(-18)).toBe(DayPhase.NIGHT);
    expect(resolveDayPhase(-6.01)).toBe(DayPhase.NIGHT);
    expect(resolveDayPhase(-6)).toBe(DayPhase.TWILIGHT);
    expect(resolveDayPhase(-0.01)).toBe(DayPhase.TWILIGHT);
    expect(resolveDayPhase(0)).toBe(DayPhase.GOLDEN_HOUR);
    expect(resolveDayPhase(5.99)).toBe(DayPhase.GOLDEN_HOUR);
    expect(resolveDayPhase(6)).toBe(DayPhase.DAY);
    expect(resolveDayPhase(70)).toBe(DayPhase.DAY);
  });

  it('한낮에는 밝기 1·채도 0, 색은 #rrggbb 형식이다', () => {
    const lighting = computeSceneLighting({ sun: { altitude: 60, azimuth: 180 }, cloudCover: 0 });

    expect(lighting.phase).toBe(DayPhase.DAY);
    expect(lighting.brightness).toBe(1);
    expect(lighting.saturation).toBe(0);
    expect(lighting.skyColor).toMatch(HEX);
    expect(lighting.horizonColor).toMatch(HEX);
    expect(lighting.fogColor).toMatch(HEX);
  });

  it('밤에는 어둡고 채도가 낮지만 지형이 완전히 사라지지는 않는다', () => {
    const lighting = computeSceneLighting({ sun: { altitude: -30, azimuth: 0 }, cloudCover: 0 });

    expect(lighting.phase).toBe(DayPhase.NIGHT);
    expect(lighting.brightness).toBeGreaterThanOrEqual(0.15);
    expect(lighting.brightness).toBeLessThanOrEqual(0.4);
    expect(lighting.saturation).toBeLessThan(-0.3);
    expect(lighting.saturation).toBeGreaterThanOrEqual(-1);
  });

  it('밝기는 태양 고도에 따라 단조 증가하고 경계에서 급변하지 않는다', () => {
    const altitudes = [-20, -8, -6, -4, -2, 0, 2, 4, 6, 8, 20, 60];
    const values = altitudes.map(
      (altitude) => computeSceneLighting({ sun: { altitude, azimuth: 120 }, cloudCover: 0 }).brightness,
    );

    for (let i = 1; i < values.length; i += 1) {
      expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
      expect(values[i]! - values[i - 1]!).toBeLessThan(0.3);
    }

    const before = computeSceneLighting({ sun: { altitude: -0.01, azimuth: 120 }, cloudCover: 0 });
    const after = computeSceneLighting({ sun: { altitude: 0.01, azimuth: 120 }, cloudCover: 0 });

    expect(Math.abs(after.brightness - before.brightness)).toBeLessThan(0.02);
  });

  it('해가 떠 있으면 음영 광원 방위는 태양 방위를 따른다', () => {
    const lighting = computeSceneLighting({ sun: { altitude: 25, azimuth: 247 }, cloudCover: 0 });

    expect(lighting.hillshadeDirection).toBeCloseTo(247, 6);
  });

  it('낮은 해는 한낮보다 그림자가 강하고, 흐리면 약해지며, 밤에는 가장 약하다', () => {
    const low = computeSceneLighting({ sun: { altitude: 10, azimuth: 100 }, cloudCover: 0 });
    const high = computeSceneLighting({ sun: { altitude: 70, azimuth: 180 }, cloudCover: 0 });
    const cloudy = computeSceneLighting({ sun: { altitude: 10, azimuth: 100 }, cloudCover: 100 });
    const night = computeSceneLighting({ sun: { altitude: -30, azimuth: 0 }, cloudCover: 0 });

    expect(low.shadowStrength).toBeGreaterThan(high.shadowStrength);
    expect(cloudy.shadowStrength).toBeLessThan(low.shadowStrength * 0.6);
    expect(night.shadowStrength).toBeLessThan(high.shadowStrength);

    for (const lighting of [low, high, cloudy, night]) {
      expect(lighting.shadowStrength).toBeGreaterThanOrEqual(0);
      expect(lighting.shadowStrength).toBeLessThanOrEqual(1);
    }
  });

  it('골든아워의 지평선은 낮보다 붉다', () => {
    const golden = computeSceneLighting({ sun: { altitude: 2, azimuth: 280 }, cloudCover: 0 });
    const day = computeSceneLighting({ sun: { altitude: 50, azimuth: 180 }, cloudCover: 0 });
    const toRedness = (hex: string) => parseInt(hex.slice(1, 3), 16) - parseInt(hex.slice(5, 7), 16);

    expect(toRedness(golden.horizonColor)).toBeGreaterThan(toRedness(day.horizonColor));
  });
});

describe('WeatherEffect', () => {
  it('WMO 코드로 효과 종류를 정한다', () => {
    const resolveKind = (weatherCode: number, precipitation = 1) =>
      resolveWeatherEffect({ weatherCode, precipitation, cloudCover: 80 }).kind;

    expect(resolveKind(0, 0)).toBe(WeatherEffectKind.NONE);
    expect(resolveKind(3, 0)).toBe(WeatherEffectKind.NONE);
    expect(resolveKind(45, 0)).toBe(WeatherEffectKind.FOG);
    expect(resolveKind(48, 0)).toBe(WeatherEffectKind.FOG);
    expect(resolveKind(53)).toBe(WeatherEffectKind.RAIN);
    expect(resolveKind(63)).toBe(WeatherEffectKind.RAIN);
    expect(resolveKind(81)).toBe(WeatherEffectKind.RAIN);
    expect(resolveKind(95)).toBe(WeatherEffectKind.RAIN);
    expect(resolveKind(73)).toBe(WeatherEffectKind.SNOW);
    expect(resolveKind(77)).toBe(WeatherEffectKind.SNOW);
    expect(resolveKind(86)).toBe(WeatherEffectKind.SNOW);
  });

  it('세기는 0–1이고 강수량이 많을수록 커진다', () => {
    const light = resolveWeatherEffect({ weatherCode: 61, precipitation: 0.3, cloudCover: 90 });
    const heavy = resolveWeatherEffect({ weatherCode: 65, precipitation: 12, cloudCover: 100 });
    const none = resolveWeatherEffect({ weatherCode: 1, precipitation: 0, cloudCover: 10 });

    expect(none.intensity).toBe(0);
    expect(light.intensity).toBeGreaterThan(0);
    expect(heavy.intensity).toBeGreaterThan(light.intensity);
    expect(heavy.intensity).toBeLessThanOrEqual(1);
  });
});

describe('TreeScatter', () => {
  const PATH = [
    { lng: 127.0, lat: 37.0 },
    { lng: 127.004, lat: 37.0 },
    { lng: 127.004, lat: 37.003 },
  ];
  const OPTIONS = { path: PATH, corridorMeters: 120, spacingMeters: 12, clearanceMeters: 4, seed: 7, maxCount: 20000 };

  it('회랑 안에만, 등산로 여유 거리 밖에만 나무를 놓는다', () => {
    const points = scatterTreePoints(OPTIONS);

    expect(points.length).toBeGreaterThan(300);

    for (const point of points) {
      const distance = computeDistanceToPath(point, PATH);

      expect(distance).toBeLessThanOrEqual(121);
      expect(distance).toBeGreaterThanOrEqual(3.9);
    }
  });

  it('같은 시드는 같은 결과, 다른 시드는 다른 결과다', () => {
    expect(scatterTreePoints(OPTIONS)).toEqual(scatterTreePoints(OPTIONS));
    expect(scatterTreePoints({ ...OPTIONS, seed: 8 })).not.toEqual(scatterTreePoints(OPTIONS));
  });

  it('격자처럼 줄 서지 않도록 위치를 흩뜨린다', () => {
    const points = scatterTreePoints(OPTIONS);
    const distinctLatitudes = new Set(points.map((point) => point.lat.toFixed(6))).size;

    expect(distinctLatitudes).toBeGreaterThan(points.length * 0.5);
  });

  it('최대 개수를 넘지 않고, 줄일 때도 경로 전체에 고르게 남긴다', () => {
    const capped = scatterTreePoints({ ...OPTIONS, maxCount: 200 });

    expect(capped.length).toBeLessThanOrEqual(200);
    expect(capped.length).toBeGreaterThan(150);

    const nearStart = capped.filter((point) => computeDistance(point, PATH[0]!) < 150).length;
    const nearEnd = capped.filter((point) => computeDistance(point, PATH[2]!) < 150).length;

    expect(nearStart).toBeGreaterThan(5);
    expect(nearEnd).toBeGreaterThan(5);
  });

  it('경로가 두 점 미만이면 빈 배열이다', () => {
    expect(scatterTreePoints({ ...OPTIONS, path: [] })).toEqual([]);
    expect(scatterTreePoints({ ...OPTIONS, path: [PATH[0]!] })).toEqual([]);
  });

  it('식생색(녹색 우세·너무 밝지 않음)만 통과시킨다', () => {
    expect(isVegetationColor(58, 84, 46)).toBe(true);
    expect(isVegetationColor(34, 52, 30)).toBe(true);
    expect(isVegetationColor(96, 110, 70)).toBe(true);
    expect(isVegetationColor(190, 186, 178)).toBe(false);
    expect(isVegetationColor(235, 235, 235)).toBe(false);
    expect(isVegetationColor(120, 110, 100)).toBe(false);
    expect(isVegetationColor(60, 80, 120)).toBe(false);
    expect(isVegetationColor(8, 9, 8)).toBe(false);
  });

  it('나무 밑면은 반지름만큼 떨어진 닫힌 다각형 링이다', () => {
    const center = { lng: 127, lat: 37 };
    const ring = buildTreeRing(center, 2.5, 6);

    expect(ring).toHaveLength(7);
    expect(ring[0]).toEqual(ring[6]);

    for (const vertex of ring.slice(0, 6)) {
      expect(computeDistance(center, vertex)).toBeGreaterThan(2.3);
      expect(computeDistance(center, vertex)).toBeLessThan(2.7);
    }
  });
});
