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

const rateByEffort = (distance: number, ascent: number): DifficultyGrade => {
  const effort = distance / 1000 + ascent / 100;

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

/** 거리·누적 상승·sac_scale로 난이도 등급을 매긴다 */
export const rateDifficulty = ({ distance, ascent, maxSacScale }: DifficultyInput): DifficultyGrade => {
  const effortRank = GRADE_ORDER.indexOf(rateByEffort(distance, ascent));
  const floorRank = GRADE_ORDER.indexOf(getSacScaleFloor(maxSacScale));

  return GRADE_ORDER[Math.max(effortRank, floorRank)] ?? DifficultyGrade.EXPERT;
};
