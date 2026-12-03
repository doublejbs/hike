import type { WeatherEffect } from '../../model/WeatherEffect';
import { WeatherEffectKind } from '../../model/WeatherEffectKind';
import { clamp } from '../../util/MathUtil';
import { toCloudFraction } from './CloudCover';

interface WeatherEffectInput {
  /** WMO 날씨 코드 */
  weatherCode: number;
  /** 시간당 강수량 (mm/h) */
  precipitation: number;
  /** 운량 (0–100 %) */
  cloudCover: number;
}

interface CodeRange {
  min: number;
  max: number;
}

const FOG_CODES: CodeRange[] = [{ min: 45, max: 48 }];
const RAIN_CODES: CodeRange[] = [
  { min: 51, max: 67 },
  { min: 80, max: 82 },
  { min: 95, max: 99 },
];
const SNOW_CODES: CodeRange[] = [
  { min: 71, max: 77 },
  { min: 85, max: 86 },
];
/** 뇌우 코드 범위 */
const THUNDERSTORM_CODES: CodeRange[] = [{ min: 95, max: 99 }];

/** 안개 기본 세기 (45: 안개, 48: 착빙 안개) */
const FOG_BASE_INTENSITY = 0.6;
const RIME_FOG_INTENSITY = 0.75;
const RIME_FOG_CODE = 48;
/** 운량이 안개 세기에 더하는 최대치 */
const FOG_CLOUD_BONUS = 0.15;
/** 강수 코드인데 강수량이 0이어도 보이도록 하는 최소 세기 */
const MIN_PRECIPITATION_INTENSITY = 0.15;
const THUNDERSTORM_MIN_INTENSITY = 0.5;
/** 세기 포화 기준 강수량 (mm/h). 1 − exp(−p / k) */
const RAIN_SATURATION_MM = 4;
/** 눈은 같은 수당량이라도 시야를 더 가리므로 더 빨리 포화한다 */
const SNOW_SATURATION_MM = 2;

const NO_EFFECT: WeatherEffect = { kind: WeatherEffectKind.NONE, intensity: 0 };

const isInRanges = (code: number, ranges: CodeRange[]): boolean =>
  ranges.some((range) => code >= range.min && code <= range.max);

const resolveKind = (code: number): WeatherEffectKind => {
  if (isInRanges(code, FOG_CODES)) {
    return WeatherEffectKind.FOG;
  }

  if (isInRanges(code, RAIN_CODES)) {
    return WeatherEffectKind.RAIN;
  }

  if (isInRanges(code, SNOW_CODES)) {
    return WeatherEffectKind.SNOW;
  }

  return WeatherEffectKind.NONE;
};

/** 강수량을 포화 곡선으로 0–1에 맞추고 코드별 최소 세기를 보장한다 */
const computePrecipitationIntensity = (
  precipitation: number,
  saturationMm: number,
  minIntensity: number,
): number => {
  const amount = Number.isFinite(precipitation) ? Math.max(0, precipitation) : 0;
  const scaled = 1 - Math.exp(-amount / saturationMm);

  return clamp(minIntensity + (1 - minIntensity) * scaled, 0, 1);
};

/** 예보(WMO 코드·강수량·운량)로 안개/비/눈 효과와 세기를 정한다 */
export const resolveWeatherEffect = ({
  weatherCode,
  precipitation,
  cloudCover,
}: WeatherEffectInput): WeatherEffect => {
  if (!Number.isFinite(weatherCode)) {
    return { ...NO_EFFECT };
  }

  const code = Math.round(weatherCode);
  const kind = resolveKind(code);

  if (kind === WeatherEffectKind.FOG) {
    const cloud = toCloudFraction(cloudCover);
    const base = code === RIME_FOG_CODE ? RIME_FOG_INTENSITY : FOG_BASE_INTENSITY;

    return { kind, intensity: clamp(base + FOG_CLOUD_BONUS * cloud, 0, 1) };
  }

  if (kind === WeatherEffectKind.RAIN) {
    const minIntensity = isInRanges(code, THUNDERSTORM_CODES)
      ? THUNDERSTORM_MIN_INTENSITY
      : MIN_PRECIPITATION_INTENSITY;

    return {
      kind,
      intensity: computePrecipitationIntensity(precipitation, RAIN_SATURATION_MM, minIntensity),
    };
  }

  if (kind === WeatherEffectKind.SNOW) {
    return {
      kind,
      intensity: computePrecipitationIntensity(
        precipitation,
        SNOW_SATURATION_MM,
        MIN_PRECIPITATION_INTENSITY,
      ),
    };
  }

  return { ...NO_EFFECT };
};
