import { clamp } from '../../util/MathUtil';

/** 운량 최대값 (%) */
export const MAX_CLOUD_COVER = 100;

/** 운량(0–100 %) → 흐림 정도(0–1). 유한하지 않은 값은 0 */
export const toCloudFraction = (cloudCover: number): number =>
  Number.isFinite(cloudCover) ? clamp(cloudCover / MAX_CLOUD_COVER, 0, 1) : 0;
