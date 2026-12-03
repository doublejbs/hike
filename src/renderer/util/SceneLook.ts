import { toCloudFraction } from '@shared/domain/scene/CloudCover';
import type { SceneLighting, SunPosition } from '@shared/model/SceneLighting';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';
import type { WeatherEffect } from '@shared/model/WeatherEffect';
import { MAX_CHANNEL, formatHexColor, parseHexColor } from '@shared/util/Color';
import { clamp, lerp } from '@shared/util/MathUtil';
import { LightAnchor } from '@renderer/model/LightAnchor';

/** 입체(fill-extrusion) 광원 */
export interface SceneLight {
  anchor: LightAnchor;
  /** [거리, 방위(북 0° 시계 방향), 극각(0° 천정 ~ 90° 지평선)] */
  position: [number, number, number];
  /** `#rrggbb` */
  color: string;
  intensity: number;
}

/** 계획 화면(기본 스타일)의 장면 관련 값. MapStyle의 상수로 만든다 */
export interface SceneBaseLook {
  skyColor: string;
  horizonColor: string;
  fogColor: string;
  fogGroundBlend: number;
  horizonFogBlend: number;
  rasterBrightnessMax: number;
  rasterSaturation: number;
  hillshadeExaggeration: number;
  hillshadeDirection: number;
  hillshadeAltitude: number;
  /** 스타일 기본 입체 광원 */
  defaultLight: SceneLight;
}

export interface SceneLook extends SceneBaseLook {
  /** null이면 스타일 기본 광원(defaultLight)을 그대로 쓴다. 시간대 조명이 켜져 있으면 anchor는 map(북 기준 방위) */
  light: SceneLight | null;
  /** 입체(나무·건물) 색에 곱하는 밝기 계수 (0–1, 양자화됨). 1이면 원래 색 */
  extrusionShade: number;
}

interface SceneLookInput {
  /** 시간대 조명. null이면 조명 효과 끔 */
  lighting: SceneLighting | null;
  sun: SunPosition | null;
  /** 운량 (0–100 %). 조명이 꺼져 있을 때 음영 약화에만 쓴다 (조명 계산에는 이미 반영됨) */
  cloudCover: number;
  /** 날씨 안개 강화 정도 (0–1) */
  fog: number;
}

/** 음영기복 세기 = 최소 + 범위 × 그림자 세기 */
const MIN_HILLSHADE_EXAGGERATION = 0.08;
const HILLSHADE_EXAGGERATION_RANGE = 0.42;
/** 해가 지평선 근처·아래일 때도 음영 광원 고도는 이 값 이상 (°) */
const MIN_LIGHT_ALTITUDE = 8;
const MAX_LIGHT_ALTITUDE = 85;
const ZENITH_DEGREES = 90;
/** 입체 광원 거리 (스타일 스펙 기본값) */
const LIGHT_RADIAL = 1.15;
/** 입체 광원 세기 = 최소 + 범위 × 그림자 세기 */
const MIN_LIGHT_INTENSITY = 0.2;
const LIGHT_INTENSITY_RANGE = 0.4;
/** 조명이 꺼진 상태에서 완전히 흐릴 때 음영기복·입체 광원 세기 감소 비율 */
const CLOUD_SHADOW_REDUCTION = 0.6;
/** 안개 최대일 때 지면 안개 시작 위치 (0 화면 중심 ~ 1 지평선) */
const FOGGY_GROUND_BLEND = 0.12;
const FOGGY_HORIZON_BLEND = 1;
/** 안개 최대일 때 안개색을 옅은 회색 쪽으로 섞는 비율 */
const FOG_GRAY_MIX = 0.6;
const FOG_GRAY_LEVEL = 0.82;
/** 입체 광원은 항상 흰색: 광원 색이 1 미만이면 셰이더가 채널마다 0.3 × (1 − 광원 색) 하한을 둬 밤에 균일한 회색이 된다 */
const WHITE_LIGHT_COLOR = '#ffffff';

/**
 * 입체 색 계수 양자화 단계 수. 계수가 바뀌면 데이터 기반 색 표현식이 바뀌어 타일 버킷을 다시 만드므로
 * 하루 전체에서 바뀌는 횟수를 이 단계 수 이하로 제한한다.
 */
export const EXTRUSION_SHADE_STEPS = 10;
/** 부동소수 오차로 경계값이 아래 단계로 내려가지 않게 하는 여유 */
const SHADE_EPSILON = 1e-9;

/** 안개가 짙을수록 안개색을 밝기에 맞춘 옅은 회색으로 섞는다 */
const mixFogColor = (hex: string, fog: number, brightness: number): string => {
  if (fog <= 0) {
    return hex;
  }

  const [r, g, b] = parseHexColor(hex);
  const gray = FOG_GRAY_LEVEL * MAX_CHANNEL * brightness;
  const t = fog * FOG_GRAY_MIX;

  return formatHexColor([lerp(r, gray, t), lerp(g, gray, t), lerp(b, gray, t)]);
};

/** 색을 계수만큼 어둡게 한다 (`#rrggbb`) */
export const scaleHexColor = (hex: string, factor: number): string => {
  const [r, g, b] = parseHexColor(hex);

  return formatHexColor([r * factor, g * factor, b * factor]);
};

/**
 * 장면 밝기(0–1) → 입체 색 계수. 아래 단계로 내림 양자화(1/단계 ~ 1)하므로
 * 계수는 밝기 이하이고, 위성영상(밝기 × 기본 최대 밝기)과 비슷하거나 약간 어둡다. 낮(1)은 1.
 * 셰이더는 밝은 면을 색 × (1 + 광원 세기 − 휘도)까지 밝히므로 계수를 위성영상 비율보다 크게 두지 않는다.
 */
export const resolveExtrusionShade = (brightness: number): number => {
  if (!Number.isFinite(brightness)) {
    return 1;
  }

  const level = Math.floor(clamp(brightness, 0, 1) * EXTRUSION_SHADE_STEPS + SHADE_EPSILON);

  return Math.max(1, level) / EXTRUSION_SHADE_STEPS;
};

const resolveLightAltitude = (sun: SunPosition | null, fallback: number): number =>
  clamp(sun ? sun.altitude : fallback, MIN_LIGHT_ALTITUDE, MAX_LIGHT_ALTITUDE);

/**
 * 시간대 조명·날씨를 지도 스타일 값으로 바꾼다.
 * 조명이 꺼져 있고 날씨 영향도 없으면 base를 그대로 돌려준다 (한낮 조명은 위성영상 밝기·채도도 base와 같다).
 */
export const resolveSceneLook = ({ lighting, sun, cloudCover, fog }: SceneLookInput, base: SceneBaseLook): SceneLook => {
  const fogAmount = clamp(Number.isFinite(fog) ? fog : 0, 0, 1);
  const brightness = lighting ? clamp(lighting.brightness, 0, 1) : 1;
  const fogGroundBlend = lerp(base.fogGroundBlend, FOGGY_GROUND_BLEND, fogAmount);
  const horizonFogBlend = lerp(base.horizonFogBlend, FOGGY_HORIZON_BLEND, fogAmount);

  if (!lighting) {
    // 조명 계산이 없으니 운량만큼 음영기복·입체 광원 대비를 같은 비율로 약하게 한다
    const shadowScale = 1 - toCloudFraction(cloudCover) * CLOUD_SHADOW_REDUCTION;

    return {
      ...base,
      fogColor: mixFogColor(base.fogColor, fogAmount, 1),
      fogGroundBlend,
      horizonFogBlend,
      hillshadeExaggeration: base.hillshadeExaggeration * shadowScale,
      light:
        shadowScale < 1 ? { ...base.defaultLight, intensity: base.defaultLight.intensity * shadowScale } : null,
      extrusionShade: 1,
    };
  }

  const shadow = clamp(lighting.shadowStrength, 0, 1);
  const lightAltitude = resolveLightAltitude(sun, base.hillshadeAltitude);

  return {
    skyColor: lighting.skyColor,
    horizonColor: lighting.horizonColor,
    fogColor: mixFogColor(lighting.fogColor, fogAmount, brightness),
    fogGroundBlend,
    horizonFogBlend,
    rasterBrightnessMax: base.rasterBrightnessMax * brightness,
    rasterSaturation: clamp(base.rasterSaturation + lighting.saturation, -1, 0),
    hillshadeExaggeration: clamp(MIN_HILLSHADE_EXAGGERATION + HILLSHADE_EXAGGERATION_RANGE * shadow, 0, 1),
    hillshadeDirection: lighting.hillshadeDirection,
    hillshadeAltitude: lightAltitude,
    defaultLight: base.defaultLight,
    light: {
      anchor: LightAnchor.MAP,
      position: [LIGHT_RADIAL, lighting.hillshadeDirection, ZENITH_DEGREES - lightAltitude],
      color: WHITE_LIGHT_COLOR,
      intensity: MIN_LIGHT_INTENSITY + LIGHT_INTENSITY_RANGE * shadow,
    },
    extrusionShade: resolveExtrusionShade(brightness),
  };
};

const areLightsEqual = (a: SceneLight | null, b: SceneLight | null): boolean => {
  if (!a || !b) {
    return a === b;
  }

  return (
    a.anchor === b.anchor &&
    a.color === b.color &&
    a.intensity === b.intensity &&
    a.position.every((value, index) => value === b.position[index])
  );
};

/** 지도에 적용할 값이 모두 같은지 (같으면 스타일 갱신을 건너뛴다) */
export const areSceneLooksEqual = (a: SceneLook, b: SceneLook): boolean =>
  a.skyColor === b.skyColor &&
  a.horizonColor === b.horizonColor &&
  a.fogColor === b.fogColor &&
  a.fogGroundBlend === b.fogGroundBlend &&
  a.horizonFogBlend === b.horizonFogBlend &&
  a.rasterBrightnessMax === b.rasterBrightnessMax &&
  a.rasterSaturation === b.rasterSaturation &&
  a.hillshadeExaggeration === b.hillshadeExaggeration &&
  a.hillshadeDirection === b.hillshadeDirection &&
  a.hillshadeAltitude === b.hillshadeAltitude &&
  a.extrusionShade === b.extrusionShade &&
  areLightsEqual(a.defaultLight, b.defaultLight) &&
  areLightsEqual(a.light, b.light);

/** 비·눈일 때 안개 강화 비율 (안개 효과는 세기 그대로) */
const PRECIPITATION_FOG_RATIO = 0.5;

/** 날씨 효과 → 하늘 안개 강화 정도 (0–1) */
export const resolveFogAmount = (effect: WeatherEffect): number => {
  if (effect.kind === WeatherEffectKind.FOG) {
    return clamp(effect.intensity, 0, 1);
  }

  if (effect.kind === WeatherEffectKind.RAIN || effect.kind === WeatherEffectKind.SNOW) {
    return clamp(effect.intensity * PRECIPITATION_FOG_RATIO, 0, 1);
  }

  return 0;
};
