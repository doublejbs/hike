import type { ProfileSample } from '../../model/ProfileSample';

/** Tobler 공식으로 경사(dh/dx)에 따른 보행 속도 (km/h)를 구한다 */
export const computeToblerSpeed = (slope: number): number => 6 * Math.exp(-3.5 * Math.abs(slope + 0.05));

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

    const slope = (current.elevation - previous.elevation) / distance;
    const speedMetersPerSecond = (computeToblerSpeed(slope) * 1000) / 3600;

    seconds += distance / speedMetersPerSecond;
  }

  return seconds;
};
