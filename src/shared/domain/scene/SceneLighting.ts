import { DayPhase } from '../../model/DayPhase';
import type { SceneLighting, SunPosition } from '../../model/SceneLighting';
import type { Rgb } from '../../util/Color';
import { formatHexColor, lerpRgb } from '../../util/Color';
import { clamp, lerp } from '../../util/MathUtil';
import { toCloudFraction } from './CloudCover';

interface SceneLightingInput {
  sun: SunPosition;
  /** 운량 (0–100 %) */
  cloudCover: number;
}

/** 태양 고도별 조명 기준값. 사이 고도는 선형 보간한다 */
interface LightingKeyframe {
  altitude: number;
  sky: Rgb;
  horizon: Rgb;
  fog: Rgb;
  brightness: number;
  saturation: number;
  shadow: number;
}

/** 박명 시작 고도 (°). 이보다 낮으면 밤 */
const TWILIGHT_ALTITUDE = -6;
/** 골든아워 시작 고도 (°) */
const GOLDEN_HOUR_ALTITUDE = 0;
/** 낮 시작 고도 (°) */
const DAY_ALTITUDE = 6;

/** 밤 음영 광원 방위 (°). 지도 관례인 북서 광원 — 달빛 가정 */
const NIGHT_HILLSHADE_DIRECTION = 315;
/** 이 고도에서 태양 방위 → 밤 고정 방위로 넘어가기 시작한다 */
const HILLSHADE_BLEND_START_ALTITUDE = TWILIGHT_ALTITUDE;
/** 이 고도 이하에서는 밤 고정 방위만 쓴다 */
const HILLSHADE_BLEND_END_ALTITUDE = -12;

/** 완전히 흐릴 때 색을 회색 쪽으로 섞는 비율 */
const CLOUD_GRAY_MIX = 0.55;
/** 완전히 흐릴 때 추가 채도 감소량 */
const CLOUD_DESATURATION = 0.25;
/** 완전히 흐릴 때 밝기 감소 비율 */
const CLOUD_DIMMING = 0.12;
/** 완전히 흐릴 때 그림자 감소 비율 */
const CLOUD_SHADOW_REDUCTION = 0.7;

/** 고도 오름차순. 첫·마지막 키프레임 밖은 양 끝 값으로 고정한다 */
const KEYFRAMES: LightingKeyframe[] = [
  {
    altitude: -18,
    sky: [11, 16, 38],
    horizon: [26, 34, 56],
    fog: [20, 26, 42],
    brightness: 0.22,
    saturation: -0.6,
    shadow: 0.08,
  },
  {
    altitude: TWILIGHT_ALTITUDE,
    sky: [30, 42, 74],
    horizon: [74, 70, 104],
    fog: [52, 56, 80],
    brightness: 0.38,
    saturation: -0.45,
    shadow: 0.14,
  },
  {
    altitude: GOLDEN_HOUR_ALTITUDE,
    sky: [74, 111, 165],
    horizon: [240, 138, 75],
    fog: [201, 138, 106],
    brightness: 0.62,
    saturation: -0.2,
    shadow: 0.5,
  },
  {
    altitude: DAY_ALTITUDE,
    sky: [111, 159, 216],
    horizon: [245, 195, 138],
    fog: [216, 200, 184],
    brightness: 0.85,
    saturation: -0.08,
    shadow: 0.78,
  },
  {
    altitude: 15,
    sky: [91, 155, 224],
    horizon: [207, 227, 245],
    fog: [223, 232, 240],
    brightness: 1,
    saturation: 0,
    shadow: 0.72,
  },
  {
    altitude: 90,
    sky: [91, 155, 224],
    horizon: [207, 227, 245],
    fog: [223, 232, 240],
    brightness: 1,
    saturation: 0,
    shadow: 0.42,
  },
];

/** 흐림 정도(0–1)만큼 같은 밝기의 회색 쪽으로 섞는다 */
const mixTowardGray = (rgb: Rgb, amount: number): Rgb => {
  const gray = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];

  return lerpRgb(rgb, [gray, gray, gray], amount);
};

/** 고도를 감싸는 두 키프레임과 그 사이 비율 */
const findKeyframePair = (
  altitude: number,
): { lower: LightingKeyframe; upper: LightingKeyframe; t: number } => {
  const first = KEYFRAMES[0]!;
  const last = KEYFRAMES[KEYFRAMES.length - 1]!;

  if (altitude <= first.altitude) {
    return { lower: first, upper: first, t: 0 };
  }

  for (let i = 1; i < KEYFRAMES.length; i += 1) {
    const lower = KEYFRAMES[i - 1]!;
    const upper = KEYFRAMES[i]!;

    if (altitude <= upper.altitude) {
      return { lower, upper, t: (altitude - lower.altitude) / (upper.altitude - lower.altitude) };
    }
  }

  return { lower: last, upper: last, t: 0 };
};

/** 두 방위 사이를 짧은 쪽 호로 보간한다 (0–360°) */
const lerpAngle = (from: number, to: number, t: number): number => {
  const delta = ((((to - from) % 360) + 540) % 360) - 180;

  return (((from + delta * t) % 360) + 360) % 360;
};

/** 해가 떠 있거나 박명이면 태양 방위, 깊은 밤으로 갈수록 북서 고정 광원으로 옮겨 간다 */
const resolveHillshadeDirection = (sun: SunPosition): number => {
  if (sun.altitude >= HILLSHADE_BLEND_START_ALTITUDE) {
    return sun.azimuth;
  }

  const t = clamp(
    (HILLSHADE_BLEND_START_ALTITUDE - sun.altitude) /
      (HILLSHADE_BLEND_START_ALTITUDE - HILLSHADE_BLEND_END_ALTITUDE),
    0,
    1,
  );

  return lerpAngle(sun.azimuth, NIGHT_HILLSHADE_DIRECTION, t);
};

/** 밤 < −6° ≤ 박명 < 0° ≤ 골든아워 < 6° ≤ 낮 */
export const resolveDayPhase = (altitude: number): DayPhase => {
  if (altitude < TWILIGHT_ALTITUDE) {
    return DayPhase.NIGHT;
  }

  if (altitude < GOLDEN_HOUR_ALTITUDE) {
    return DayPhase.TWILIGHT;
  }

  if (altitude < DAY_ALTITUDE) {
    return DayPhase.GOLDEN_HOUR;
  }

  return DayPhase.DAY;
};

/**
 * 태양 위치·운량으로 장면 조명을 계산한다.
 * 키프레임을 고도로 연속 보간하므로 시간대 경계에서 값이 튀지 않는다. 흐릴수록 회색·어둡게, 그림자는 약하게.
 */
export const computeSceneLighting = ({ sun, cloudCover }: SceneLightingInput): SceneLighting => {
  const altitude = Number.isFinite(sun.altitude) ? sun.altitude : KEYFRAMES[0]!.altitude;
  const cloud = toCloudFraction(cloudCover);
  const { lower, upper, t } = findKeyframePair(altitude);
  const grayMix = cloud * CLOUD_GRAY_MIX;
  const brightness = lerp(lower.brightness, upper.brightness, t) * (1 - cloud * CLOUD_DIMMING);
  const saturation = lerp(lower.saturation, upper.saturation, t) - cloud * CLOUD_DESATURATION;
  const shadow = lerp(lower.shadow, upper.shadow, t) * (1 - cloud * CLOUD_SHADOW_REDUCTION);

  return {
    phase: resolveDayPhase(altitude),
    skyColor: formatHexColor(mixTowardGray(lerpRgb(lower.sky, upper.sky, t), grayMix)),
    horizonColor: formatHexColor(mixTowardGray(lerpRgb(lower.horizon, upper.horizon, t), grayMix)),
    fogColor: formatHexColor(mixTowardGray(lerpRgb(lower.fog, upper.fog, t), grayMix)),
    brightness: clamp(brightness, 0, 1),
    saturation: clamp(saturation, -1, 0),
    hillshadeDirection: resolveHillshadeDirection({ altitude, azimuth: sun.azimuth }),
    shadowStrength: clamp(shadow, 0, 1),
  };
};
