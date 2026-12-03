import { describe, expect, it } from 'vitest';
import type { HillshadeLayerSpecification, RasterLayerSpecification } from 'maplibre-gl';
import { DayPhase } from '@shared/model/DayPhase';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';
import type { SceneLighting } from '@shared/model/SceneLighting';
import { MapLayerId } from '@renderer/map/MapLayerId';
import { createBaseStyle } from '@renderer/map/MapStyle';
import { SCENE_BASE_LOOK } from '@renderer/map/SceneStyle';
import {
  EXTRUSION_SHADE_STEPS,
  areSceneLooksEqual,
  resolveExtrusionShade,
  resolveFogAmount,
  resolveSceneLook,
  scaleHexColor,
} from '@renderer/util/SceneLook';

/** 복원 기준값은 실제 기본 스타일에서 온 값이어야 한다 (아래 첫 describe에서 검증) */
const BASE = SCENE_BASE_LOOK;

const createLighting = (overrides: Partial<SceneLighting> = {}): SceneLighting => ({
  phase: DayPhase.DAY,
  skyColor: '#5b9be0',
  horizonColor: '#cfe3f5',
  fogColor: '#dfe8f0',
  brightness: 1,
  saturation: 0,
  hillshadeDirection: 180,
  shadowStrength: 0.7,
  ...overrides,
});

const NOON = { altitude: 60, azimuth: 180 };

describe('SCENE_BASE_LOOK', () => {
  it('복원 기준값이 기본 스타일의 실제 하늘·위성영상·음영기복·광원 값과 같다', () => {
    const style = createBaseStyle(1);
    const satellite = style.layers.find((layer) => layer.id === MapLayerId.SATELLITE) as RasterLayerSpecification;
    const hillshade = style.layers.find((layer) => layer.id === MapLayerId.HILLSHADE) as HillshadeLayerSpecification;

    expect(style.sky?.['sky-color']).toBe(BASE.skyColor);
    expect(style.sky?.['horizon-color']).toBe(BASE.horizonColor);
    expect(style.sky?.['fog-color']).toBe(BASE.fogColor);
    expect(style.sky?.['fog-ground-blend']).toBe(BASE.fogGroundBlend);
    expect(style.sky?.['horizon-fog-blend']).toBe(BASE.horizonFogBlend);
    expect(satellite.paint?.['raster-brightness-max']).toBe(BASE.rasterBrightnessMax);
    expect(satellite.paint?.['raster-saturation']).toBe(BASE.rasterSaturation);
    expect(hillshade.paint?.['hillshade-exaggeration']).toBe(BASE.hillshadeExaggeration);
    expect(hillshade.paint?.['hillshade-illumination-direction']).toBe(BASE.hillshadeDirection);
    expect(hillshade.paint?.['hillshade-illumination-altitude']).toBe(BASE.hillshadeAltitude);
    expect(style.light?.anchor).toBe(BASE.defaultLight.anchor);
    expect(style.light?.position).toEqual(BASE.defaultLight.position);
    expect(style.light?.color).toBe(BASE.defaultLight.color);
    expect(style.light?.intensity).toBe(BASE.defaultLight.intensity);
  });
});

describe('SceneLook', () => {
  it('조명·날씨가 모두 꺼져 있으면 기본 스타일 값을 그대로 쓴다', () => {
    const look = resolveSceneLook({ lighting: null, sun: null, cloudCover: 0, fog: 0 }, BASE);

    expect(look).toMatchObject(BASE);
    expect(look.light).toBeNull();
  });

  it('한낮 조명이면 위성영상 밝기·채도는 기본값과 같다', () => {
    const look = resolveSceneLook({ lighting: createLighting(), sun: NOON, cloudCover: 0, fog: 0 }, BASE);

    expect(look.rasterBrightnessMax).toBeCloseTo(BASE.rasterBrightnessMax, 6);
    expect(look.rasterSaturation).toBeCloseTo(BASE.rasterSaturation, 6);
    expect(look.skyColor).toBe('#5b9be0');
    expect(look.horizonColor).toBe('#cfe3f5');
    expect(look.fogColor).toBe('#dfe8f0');
  });

  it('밤에는 위성영상이 어둡고 채도가 낮아지되 채도는 -1 아래로 내려가지 않는다', () => {
    const night = createLighting({ phase: DayPhase.NIGHT, brightness: 0.22, saturation: -0.95 });
    const look = resolveSceneLook({ lighting: night, sun: { altitude: -30, azimuth: 0 }, cloudCover: 0, fog: 0 }, BASE);

    expect(look.rasterBrightnessMax).toBeCloseTo(BASE.rasterBrightnessMax * 0.22, 6);
    expect(look.rasterSaturation).toBeGreaterThanOrEqual(-1);
    expect(look.rasterSaturation).toBeLessThan(BASE.rasterSaturation);
  });

  it('음영기복·입체 광원 방위는 조명 방위를 따르고, 해가 높을수록 광원이 위로 간다', () => {
    const lighting = createLighting({ hillshadeDirection: 247 });
    const low = resolveSceneLook({ lighting, sun: { altitude: 10, azimuth: 247 }, cloudCover: 0, fog: 0 }, BASE);
    const high = resolveSceneLook({ lighting, sun: { altitude: 70, azimuth: 247 }, cloudCover: 0, fog: 0 }, BASE);

    expect(low.hillshadeDirection).toBe(247);
    expect(low.light?.position[1]).toBe(247);
    expect(high.light!.position[2]).toBeLessThan(low.light!.position[2]);
    expect(high.hillshadeAltitude).toBeGreaterThan(low.hillshadeAltitude);

    for (const look of [low, high]) {
      expect(look.light!.position[2]).toBeGreaterThanOrEqual(0);
      expect(look.light!.position[2]).toBeLessThanOrEqual(90);
      expect(look.hillshadeAltitude).toBeGreaterThan(0);
      expect(look.hillshadeAltitude).toBeLessThanOrEqual(90);
    }
  });

  it('해가 지평선 아래여도 음영 광원 고도는 양수로 유지한다', () => {
    const lighting = createLighting({ phase: DayPhase.NIGHT, brightness: 0.22, shadowStrength: 0.08 });
    const look = resolveSceneLook({ lighting, sun: { altitude: -40, azimuth: 10 }, cloudCover: 0, fog: 0 }, BASE);

    expect(look.hillshadeAltitude).toBeGreaterThan(0);
  });

  it('그림자 세기가 클수록 음영기복과 입체 광원 대비가 강하다', () => {
    const weak = resolveSceneLook({ lighting: createLighting({ shadowStrength: 0.1 }), sun: NOON, cloudCover: 0, fog: 0 }, BASE);
    const strong = resolveSceneLook({ lighting: createLighting({ shadowStrength: 0.8 }), sun: NOON, cloudCover: 0, fog: 0 }, BASE);

    expect(strong.hillshadeExaggeration).toBeGreaterThan(weak.hillshadeExaggeration);
    expect(strong.light!.intensity).toBeGreaterThan(weak.light!.intensity);
    expect(strong.hillshadeExaggeration).toBeLessThanOrEqual(1);
  });

  it('입체 광원 색은 항상 흰색이다 (셰이더의 회색 하한을 피하고 밝기는 입체 색 계수로 낮춘다)', () => {
    const day = resolveSceneLook({ lighting: createLighting(), sun: NOON, cloudCover: 0, fog: 0 }, BASE);
    const night = resolveSceneLook(
      { lighting: createLighting({ brightness: 0.22 }), sun: { altitude: -30, azimuth: 0 }, cloudCover: 0, fog: 0 },
      BASE,
    );

    expect(day.light!.color).toBe('#ffffff');
    expect(night.light!.color).toBe('#ffffff');
  });

  it('입체 색 계수: 낮은 1, 밤은 위성영상 밝기 비율 이하, 조명이 꺼져 있으면 1', () => {
    const day = resolveSceneLook({ lighting: createLighting(), sun: NOON, cloudCover: 0, fog: 0 }, BASE);
    const night = resolveSceneLook(
      { lighting: createLighting({ brightness: 0.22 }), sun: { altitude: -30, azimuth: 0 }, cloudCover: 0, fog: 0 },
      BASE,
    );
    const off = resolveSceneLook({ lighting: null, sun: null, cloudCover: 80, fog: 0.5 }, BASE);

    expect(day.extrusionShade).toBe(1);
    expect(off.extrusionShade).toBe(1);
    expect(night.extrusionShade).toBeGreaterThan(0);
    expect(night.extrusionShade).toBeLessThanOrEqual(0.22 + 1e-9);
  });

  it('입체 색 계수는 밝기에 대해 단조 증가하고 양자화 단계 수가 제한된다', () => {
    const levels = new Set<number>();
    let previous = 0;

    for (let i = 0; i <= 1000; i += 1) {
      const brightness = i / 1000;
      const shade = resolveExtrusionShade(brightness);

      expect(shade).toBeGreaterThanOrEqual(previous);
      expect(shade).toBeGreaterThan(0);
      expect(shade).toBeLessThanOrEqual(1);
      expect(shade).toBeLessThanOrEqual(Math.max(brightness, 1 / EXTRUSION_SHADE_STEPS) + 1e-9);
      levels.add(shade);
      previous = shade;
    }

    expect(EXTRUSION_SHADE_STEPS).toBeGreaterThanOrEqual(6);
    expect(EXTRUSION_SHADE_STEPS).toBeLessThanOrEqual(10);
    expect(levels.size).toBe(EXTRUSION_SHADE_STEPS);
    expect(resolveExtrusionShade(1)).toBe(1);
    expect(resolveExtrusionShade(0.38)).toBeLessThanOrEqual(0.38);
    expect(resolveExtrusionShade(Number.NaN)).toBe(1);
    expect(resolveExtrusionShade(-1)).toBe(1 / EXTRUSION_SHADE_STEPS);
  });

  it('밝기가 같은 단계 안에서 조금 바뀌면 계수는 그대로다', () => {
    expect(resolveExtrusionShade(0.41)).toBe(resolveExtrusionShade(0.43));
  });

  it('색을 계수만큼 어둡게 한다 (1이면 그대로)', () => {
    expect(scaleHexColor('#b3a99c', 1)).toBe('#b3a99c');
    expect(scaleHexColor('#b3a99c', 0.5)).toBe('#5a554e');
    expect(scaleHexColor('#ffffff', 0)).toBe('#000000');
  });

  it('시간대 조명이 꺼져 있어도 흐리면 음영기복이 약해진다', () => {
    const clear = resolveSceneLook({ lighting: null, sun: null, cloudCover: 0, fog: 0 }, BASE);
    const cloudy = resolveSceneLook({ lighting: null, sun: null, cloudCover: 100, fog: 0 }, BASE);

    expect(cloudy.hillshadeExaggeration).toBeLessThan(clear.hillshadeExaggeration);
    expect(cloudy.hillshadeExaggeration).toBeGreaterThan(0);
  });

  it('시간대 조명이 꺼져 있어도 흐리면 입체 광원 세기를 운량만큼 낮추고 위치·색은 기본 광원을 따른다', () => {
    const clear = resolveSceneLook({ lighting: null, sun: null, cloudCover: 0, fog: 0 }, BASE);
    const halfCloudy = resolveSceneLook({ lighting: null, sun: null, cloudCover: 50, fog: 0 }, BASE);
    const overcast = resolveSceneLook({ lighting: null, sun: null, cloudCover: 100, fog: 0 }, BASE);

    expect(clear.light).toBeNull();
    expect(halfCloudy.light!.intensity).toBeLessThan(BASE.defaultLight.intensity);
    expect(overcast.light!.intensity).toBeLessThan(halfCloudy.light!.intensity);
    expect(overcast.light!.intensity).toBeGreaterThan(0);

    for (const look of [halfCloudy, overcast]) {
      expect(look.light!.anchor).toBe(BASE.defaultLight.anchor);
      expect(look.light!.position).toEqual(BASE.defaultLight.position);
      expect(look.light!.color).toBe(BASE.defaultLight.color);
    }
  });

  it('같은 입력의 결과는 같은 모습으로, 값이 하나라도 다르면 다른 모습으로 판정한다', () => {
    const night = createLighting({ phase: DayPhase.NIGHT, brightness: 0.22, saturation: -0.6, hillshadeDirection: 315 });
    const a = resolveSceneLook({ lighting: night, sun: { altitude: -30, azimuth: 10 }, cloudCover: 0, fog: 0 }, BASE);
    // 깊은 밤에는 방위만 바뀌어도 음영 광원은 북서 고정이라 같은 모습이 된다
    const b = resolveSceneLook({ lighting: night, sun: { altitude: -30, azimuth: 40 }, cloudCover: 0, fog: 0 }, BASE);
    const brighter = resolveSceneLook(
      { lighting: { ...night, brightness: 0.3 }, sun: { altitude: -30, azimuth: 10 }, cloudCover: 0, fog: 0 },
      BASE,
    );
    const off = resolveSceneLook({ lighting: null, sun: null, cloudCover: 0, fog: 0 }, BASE);

    expect(areSceneLooksEqual(a, b)).toBe(true);
    expect(areSceneLooksEqual(a, brighter)).toBe(false);
    expect(areSceneLooksEqual(a, off)).toBe(false);
    expect(areSceneLooksEqual(off, resolveSceneLook({ lighting: null, sun: null, cloudCover: 0, fog: 0 }, BASE))).toBe(
      true,
    );
  });

  it('안개 세기만큼 지면 안개가 가까이 오고 지평선이 안개색에 묻힌다', () => {
    const clear = resolveSceneLook({ lighting: createLighting(), sun: NOON, cloudCover: 0, fog: 0 }, BASE);
    const foggy = resolveSceneLook({ lighting: createLighting(), sun: NOON, cloudCover: 0, fog: 1 }, BASE);

    expect(foggy.fogGroundBlend).toBeLessThan(clear.fogGroundBlend);
    expect(foggy.horizonFogBlend).toBeGreaterThan(clear.horizonFogBlend);
    expect(foggy.horizonFogBlend).toBeLessThanOrEqual(1);
    expect(foggy.fogGroundBlend).toBeGreaterThanOrEqual(0);
  });

  it('안개는 세기 그대로, 비·눈은 절반만 하늘 안개를 강화하고 효과가 없으면 0이다', () => {
    expect(resolveFogAmount({ kind: WeatherEffectKind.FOG, intensity: 0.8 })).toBeCloseTo(0.8, 6);
    expect(resolveFogAmount({ kind: WeatherEffectKind.RAIN, intensity: 0.8 })).toBeCloseTo(0.4, 6);
    expect(resolveFogAmount({ kind: WeatherEffectKind.SNOW, intensity: 1 })).toBeCloseTo(0.5, 6);
    expect(resolveFogAmount({ kind: WeatherEffectKind.NONE, intensity: 0 })).toBe(0);
  });
});
