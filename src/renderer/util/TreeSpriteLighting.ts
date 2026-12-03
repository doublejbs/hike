import type { Rgb } from '@shared/util/Color';
import { parseHexColor } from '@shared/util/Color';
import { clamp, lerp } from '@shared/util/MathUtil';

/*
 * 나무 스프라이트 시간대 조명 (밝기 계수 + 골든아워 지평선 색조). React·지도·three 의존 없음.
 */

/** 지평선 색조 최대 세기 (골든아워 한가운데) */
const GOLDEN_TINT_STRENGTH = 0.3;
/** 태양 고도 구간 (도): 박명 하한 → 골든아워 시작(지평선) → 골든아워 끝 → 색조 사라짐 */
const GOLDEN_FADE_IN_START = -6;
const GOLDEN_HOUR_START = 0;
const GOLDEN_HOUR_END = 6;
const GOLDEN_FADE_OUT_END = 12;

/** 스프라이트 셰이더에 넘기는 시간대 조명 */
export interface TreeSpriteLighting {
  /** 밝기 계수 (0–1, SceneLook.extrusionShade) */
  shade: number;
  /** 곱셈 색조 (0–1 채널, 가장 밝은 채널 1) */
  tint: Rgb;
}

export const NEUTRAL_SPRITE_LIGHTING: TreeSpriteLighting = { shade: 1, tint: [1, 1, 1] };

interface TreeSpriteLightingInput {
  shade: number;
  /** 현재 지평선 색 `#rrggbb` */
  horizonColor: string;
  /** 시간대 조명이 꺼져 있으면 null (색조 없음) */
  sunAltitude: number | null;
}

/**
 * 태양 고도(도) → 지평선 색조 가중치 (0–1). −6°에서 0으로 시작해 0°까지 올라가고, 0–6°(골든아워)는 1,
 * 6°부터 12°까지 다시 0으로 선형으로 줄어든다 (구간 경계에서 끊기지 않는다).
 */
export const resolveGoldenHourWeight = (sunAltitude: number): number => {
  if (
    !Number.isFinite(sunAltitude) ||
    sunAltitude <= GOLDEN_FADE_IN_START ||
    sunAltitude >= GOLDEN_FADE_OUT_END
  ) {
    return 0;
  }

  if (sunAltitude < GOLDEN_HOUR_START) {
    return (sunAltitude - GOLDEN_FADE_IN_START) / (GOLDEN_HOUR_START - GOLDEN_FADE_IN_START);
  }

  if (sunAltitude <= GOLDEN_HOUR_END) {
    return 1;
  }

  return (GOLDEN_FADE_OUT_END - sunAltitude) / (GOLDEN_FADE_OUT_END - GOLDEN_HOUR_END);
};

/** 입체 밝기 계수는 그대로, 골든아워에는 지평선 색(밝기는 정규화)을 약하게 곱한다 */
export const resolveTreeSpriteLighting = ({
  shade,
  horizonColor,
  sunAltitude,
}: TreeSpriteLightingInput): TreeSpriteLighting => {
  const safeShade = Number.isFinite(shade) ? clamp(shade, 0, 1) : 1;
  const weight = sunAltitude === null ? 0 : resolveGoldenHourWeight(sunAltitude) * GOLDEN_TINT_STRENGTH;
  const horizon = parseHexColor(horizonColor);
  const brightest = Math.max(...horizon);

  if (weight <= 0 || brightest <= 0) {
    return { shade: safeShade, tint: [1, 1, 1] };
  }

  const tint = horizon.map((channel) => lerp(1, channel / brightest, weight));

  return { shade: safeShade, tint: [tint[0]!, tint[1]!, tint[2]!] };
};

export const areTreeSpriteLightingsEqual = (a: TreeSpriteLighting, b: TreeSpriteLighting): boolean =>
  a.shade === b.shade && a.tint.every((channel, index) => channel === b.tint[index]);
