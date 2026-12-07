import type { ProfileSample } from '../../model/ProfileSample';
import { clamp } from '../../util/MathUtil';

/** Tobler 공식으로 경사(dh/dx)에 따른 보행 속도 (km/h)를 구한다 */
export const computeToblerSpeed = (slope: number): number => 6 * Math.exp(-3.5 * Math.abs(slope + 0.05));

/**
 * 시간 추정에 쓰는 경사(dh/dx)의 절댓값 상한 (±100%).
 * DEM 결측·이음매 구멍처럼 짧은 거리에 고도가 비정상적으로 뛰면 경사가 수십까지 나와 Tobler 속도가 0에 가까워지고,
 * 시간이 무한대로 커져 일정 계산(일조 등)이 깨진다. 이를 막기 위해 시간 계산에서만 이 값으로 제한한다.
 */
const MAX_TOBLER_SLOPE = 1;

/** 고도 프로파일을 따라 이동하는 데 걸리는 시간 (초, 휴식 제외) */
export const estimateDuration = (profile: ProfileSample[]): number => {
  let seconds = 0;

  for (let i = 1; i < profile.length; i += 1) {
    const previous = profile[i - 1]!;
    const current = profile[i]!;
    const distance = current.distance - previous.distance;

    if (distance <= 0) {
      continue;
    }

    const rawSlope = (current.elevation - previous.elevation) / distance;
    const slope = clamp(rawSlope, -MAX_TOBLER_SLOPE, MAX_TOBLER_SLOPE);
    const speedMetersPerSecond = (computeToblerSpeed(slope) * 1000) / 3600;

    seconds += distance / speedMetersPerSecond;
  }

  return seconds;
};
