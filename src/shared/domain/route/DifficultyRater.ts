import type { DifficultyExplanation } from '../../model/DifficultyExplanation';
import { DifficultyFactor } from '../../model/DifficultyFactor';
import { DifficultyGrade } from '../../model/DifficultyGrade';
import { SacScale } from '../../model/SacScale';

interface DifficultyInput {
  /** 수평 거리 (m) */
  distance: number;
  /** 누적 상승 (m) */
  ascent: number;
  /** 경로상 가장 높은 sac_scale */
  maxSacScale?: SacScale;
}

/** effort 상한 기준: 이 값 미만이면 해당 등급 */
const EASY_EFFORT_LIMIT = 8;
const MODERATE_EFFORT_LIMIT = 16;
const HARD_EFFORT_LIMIT = 28;

const SAC_SCALE_ORDER: SacScale[] = [
  SacScale.HIKING,
  SacScale.MOUNTAIN_HIKING,
  SacScale.DEMANDING_MOUNTAIN_HIKING,
  SacScale.ALPINE_HIKING,
  SacScale.DEMANDING_ALPINE_HIKING,
  SacScale.DIFFICULT_ALPINE_HIKING,
];

const GRADE_ORDER: DifficultyGrade[] = [
  DifficultyGrade.EASY,
  DifficultyGrade.MODERATE,
  DifficultyGrade.HARD,
  DifficultyGrade.EXPERT,
];

/** sac_scale 난이도 순위 (0부터). 값이 없으면 -1 */
const getSacScaleRank = (scale: SacScale | undefined): number =>
  scale === undefined ? -1 : SAC_SCALE_ORDER.indexOf(scale);

/** sac_scale 비교 (a가 더 어려우면 양수) */
const compareSacScale = (a: SacScale | undefined, b: SacScale | undefined): number =>
  getSacScaleRank(a) - getSacScaleRank(b);

/** 목록에서 가장 어려운 sac_scale을 고른다. 하나도 없으면 undefined */
export const findMaxSacScale = (scales: Iterable<SacScale | undefined>): SacScale | undefined => {
  let max: SacScale | undefined;

  for (const scale of scales) {
    if (compareSacScale(scale, max) > 0) {
      max = scale;
    }
  }

  return max;
};

/** 등급별 부담 지수 하한 */
const GRADE_EFFORT_FLOORS: Record<DifficultyGrade, number> = {
  [DifficultyGrade.EASY]: 0,
  [DifficultyGrade.MODERATE]: EASY_EFFORT_LIMIT,
  [DifficultyGrade.HARD]: MODERATE_EFFORT_LIMIT,
  [DifficultyGrade.EXPERT]: HARD_EFFORT_LIMIT,
};

/** 부담 지수의 두 몫: 거리(km)와 누적 상승(m)/100 — 부담 지수 공식은 여기 한 곳이다 */
const computeEffortParts = (
  distance: number,
  ascent: number,
): { distanceEffort: number; ascentEffort: number } => ({
  distanceEffort: distance / 1000,
  ascentEffort: ascent / 100,
});

/** 부담 지수 = 거리(km) + 누적 상승(m)/100 */
export const computeEffort = (distance: number, ascent: number): number => {
  const { distanceEffort, ascentEffort } = computeEffortParts(distance, ascent);

  return distanceEffort + ascentEffort;
};

const rateByEffort = (effort: number): DifficultyGrade => {
  if (effort < EASY_EFFORT_LIMIT) {
    return DifficultyGrade.EASY;
  }

  if (effort < MODERATE_EFFORT_LIMIT) {
    return DifficultyGrade.MODERATE;
  }

  if (effort < HARD_EFFORT_LIMIT) {
    return DifficultyGrade.HARD;
  }

  return DifficultyGrade.EXPERT;
};

const getSacScaleFloor = (scale: SacScale | undefined): DifficultyGrade => {
  const rank = getSacScaleRank(scale);

  if (rank >= getSacScaleRank(SacScale.ALPINE_HIKING)) {
    return DifficultyGrade.EXPERT;
  }

  if (rank >= getSacScaleRank(SacScale.DEMANDING_MOUNTAIN_HIKING)) {
    return DifficultyGrade.HARD;
  }

  if (rank >= getSacScaleRank(SacScale.MOUNTAIN_HIKING)) {
    return DifficultyGrade.MODERATE;
  }

  return DifficultyGrade.EASY;
};

const resolveDecidedBy = (effortRank: number, floorRank: number | null): DifficultyFactor => {
  if (floorRank === null || effortRank > floorRank) {
    return DifficultyFactor.EFFORT;
  }

  return effortRank < floorRank ? DifficultyFactor.SAC_SCALE : DifficultyFactor.BOTH;
};

/**
 * 난이도 근거 (F29-C): 부담 지수 등급과 등산로 등급(sac_scale) 하한 중 높은 쪽이 최종 등급이다.
 * 다음 등급까지 남은 부담 지수는 최종 등급보다 한 단계 높은 등급의 부담 지수 하한까지 남은 값이다 (최고 등급이면 null)
 */
export const explainDifficulty = ({
  distance,
  ascent,
  maxSacScale,
}: DifficultyInput): DifficultyExplanation => {
  const { distanceEffort, ascentEffort } = computeEffortParts(distance, ascent);
  const effort = distanceEffort + ascentEffort;
  const effortGrade = rateByEffort(effort);
  const sacFloorGrade = maxSacScale === undefined ? null : getSacScaleFloor(maxSacScale);
  const effortRank = GRADE_ORDER.indexOf(effortGrade);
  const floorRank = sacFloorGrade === null ? null : GRADE_ORDER.indexOf(sacFloorGrade);
  const gradeRank = Math.max(effortRank, floorRank ?? -1);
  const nextGrade = GRADE_ORDER[gradeRank + 1] ?? null;

  return {
    effort,
    distanceEffort,
    ascentEffort,
    effortGrade,
    sacFloorGrade,
    grade: GRADE_ORDER[gradeRank] ?? DifficultyGrade.EXPERT,
    decidedBy: resolveDecidedBy(effortRank, floorRank),
    effortToNextGrade: nextGrade === null ? null : GRADE_EFFORT_FLOORS[nextGrade] - effort,
    nextGrade,
  };
};

/** 거리·누적 상승·sac_scale로 난이도 등급을 매긴다 (기준은 explainDifficulty 한 곳) */
export const rateDifficulty = (input: DifficultyInput): DifficultyGrade => explainDifficulty(input).grade;
