import { describe, expect, it } from 'vitest';
import {
  NEUTRAL_SPRITE_LIGHTING,
  areTreeSpriteLightingsEqual,
  resolveGoldenHourWeight,
  resolveTreeSpriteLighting,
} from '@renderer/util/TreeSpriteLighting';

describe('TreeSpriteLighting — 골든아워 색조', () => {
  it('골든아워 가중치: 박명 아래·한낮은 0, 골든아워(0–6°)는 1', () => {
    expect(resolveGoldenHourWeight(-20)).toBe(0);
    expect(resolveGoldenHourWeight(-6)).toBe(0);
    expect(resolveGoldenHourWeight(-3)).toBeCloseTo(0.5);
    expect(resolveGoldenHourWeight(0)).toBe(1);
    expect(resolveGoldenHourWeight(3)).toBe(1);
    expect(resolveGoldenHourWeight(6)).toBe(1);
    expect(resolveGoldenHourWeight(9)).toBeCloseTo(0.5);
    expect(resolveGoldenHourWeight(12)).toBe(0);
    expect(resolveGoldenHourWeight(60)).toBe(0);
    expect(resolveGoldenHourWeight(Number.NaN)).toBe(0);
  });

  it('−6°~12° 사이에서 끊김 없이 부드럽게 변한다 (0.1°마다 변화량이 작다)', () => {
    let previous = resolveGoldenHourWeight(-8);

    for (let altitude = -8; altitude <= 14; altitude += 0.1) {
      const weight = resolveGoldenHourWeight(altitude);

      expect(Math.abs(weight - previous)).toBeLessThan(0.05);
      previous = weight;
    }
  });

  it('스프라이트 조명: 밝기 계수를 그대로 쓰고 지평선 색조는 골든아워에만 약하게', () => {
    const noon = resolveTreeSpriteLighting({ shade: 1, horizonColor: '#f0a050', sunAltitude: 50 });

    expect(noon).toEqual(NEUTRAL_SPRITE_LIGHTING);

    const golden = resolveTreeSpriteLighting({ shade: 0.7, horizonColor: '#f0a050', sunAltitude: 3 });

    expect(golden.shade).toBe(0.7);
    // 가장 밝은 채널(빨강)은 1, 나머지는 줄지만 약하게
    expect(golden.tint[0]).toBeCloseTo(1);
    expect(golden.tint[2]).toBeLessThan(1);
    expect(golden.tint[2]).toBeGreaterThan(0.6);

    const off = resolveTreeSpriteLighting({ shade: 0.4, horizonColor: '#f0a050', sunAltitude: null });

    expect(off.tint).toEqual([1, 1, 1]);
    expect(resolveTreeSpriteLighting({ shade: 5, horizonColor: '#000000', sunAltitude: 3 }).shade).toBe(1);
    expect(resolveTreeSpriteLighting({ shade: 0.3, horizonColor: '#000000', sunAltitude: 3 }).tint).toEqual([
      1, 1, 1,
    ]);
    expect(areTreeSpriteLightingsEqual(golden, { ...golden, tint: [...golden.tint] })).toBe(true);
    expect(areTreeSpriteLightingsEqual(golden, noon)).toBe(false);
  });
});
