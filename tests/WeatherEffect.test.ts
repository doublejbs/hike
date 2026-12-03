import { describe, expect, it } from 'vitest';
import { resolveWeatherEffect } from '@shared/domain/scene/WeatherEffect';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';

const resolve = (weatherCode: number, precipitation = 0) =>
  resolveWeatherEffect({ weatherCode, precipitation, cloudCover: 90 });

describe('WeatherEffect WMO 경계 코드', () => {
  it('어는 이슬비(56·57)·어는 비(66·67)는 비 효과다', () => {
    for (const code of [56, 57, 66, 67]) {
      const effect = resolve(code, 0.5);

      expect(effect.kind).toBe(WeatherEffectKind.RAIN);
      expect(effect.intensity).toBeGreaterThan(0);
    }
  });

  it('우박 뇌우(96·99)는 비 효과이고 강수량이 0이어도 뇌우 최소 세기(0.5) 이상이다', () => {
    for (const code of [96, 99]) {
      const effect = resolve(code, 0);

      expect(effect.kind).toBe(WeatherEffectKind.RAIN);
      expect(effect.intensity).toBeGreaterThanOrEqual(0.5);
      expect(effect.intensity).toBeLessThanOrEqual(1);
    }
  });

  it('범위 바로 바깥 코드는 효과가 없다', () => {
    for (const code of [44, 49, 50, 68, 70, 78, 79, 83, 84, 87, 94, 100]) {
      expect(resolve(code, 1).kind).toBe(WeatherEffectKind.NONE);
    }
  });

  it('뇌우가 아닌 비(67)는 강수량 0이면 뇌우보다 약하다', () => {
    expect(resolve(67, 0).intensity).toBeLessThan(resolve(96, 0).intensity);
  });
});
