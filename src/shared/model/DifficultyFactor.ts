/** 난이도 등급을 정한 요인 (F29-C) */
export enum DifficultyFactor {
  /** 부담 지수(거리·누적 상승) 등급이 더 높다 — sac_scale이 없을 때도 */
  EFFORT = 'EFFORT',
  /** 등산로 등급(sac_scale) 하한이 더 높다 */
  SAC_SCALE = 'SAC_SCALE',
  /** 둘이 같다 */
  BOTH = 'BOTH',
}
