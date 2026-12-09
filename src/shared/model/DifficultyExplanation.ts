import type { DifficultyFactor } from './DifficultyFactor';
import type { DifficultyGrade } from './DifficultyGrade';

/** 난이도 등급의 근거 (F29-C) — rateDifficulty와 같은 계산의 중간값 */
export interface DifficultyExplanation {
  /** 부담 지수 = 거리(km) + 누적 상승(m)/100 */
  effort: number;
  /** 거리 몫 (km) */
  distanceEffort: number;
  /** 상승 몫 (누적 상승 / 100) */
  ascentEffort: number;
  /** 부담 지수만으로 매긴 등급 */
  effortGrade: DifficultyGrade;
  /** 등산로 등급(sac_scale) 하한. sac_scale이 없으면 null */
  sacFloorGrade: DifficultyGrade | null;
  /** 최종 등급 (둘 중 높은 쪽) */
  grade: DifficultyGrade;
  decidedBy: DifficultyFactor;
  /** 최종 등급보다 한 단계 높아지려면 더해야 하는 부담 지수. 최고 등급이면 null */
  effortToNextGrade: number | null;
  /** 최종 등급의 다음 등급. 최고 등급이면 null */
  nextGrade: DifficultyGrade | null;
}
