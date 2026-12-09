import type { ProfileSample } from '../../model/ProfileSample';
import { GradeBand } from '../../model/GradeBand';

/** 경사 계산 시 앞뒤로 보는 표본 수 (20 m 간격 기준 ±40 m) */
const GRADE_WINDOW = 2;

/** 표본 index 주변의 국소 경사 (%) — 고도 프로파일 차트·경사 분석(F29)이 같은 값을 쓴다 */
export const computeGradeAt = (profile: ProfileSample[], index: number): number => {
  const start = profile[Math.max(0, index - GRADE_WINDOW)];
  const end = profile[Math.min(profile.length - 1, index + GRADE_WINDOW)];

  if (!start || !end) {
    return 0;
  }

  const run = end.distance - start.distance;

  return run > 0 ? ((end.elevation - start.elevation) / run) * 100 : 0;
};

/** 프로파일 조각 i(표본 i → i+1)마다의 경사 (%) — 고도 프로파일 차트·경사 분포·급경사 구간이 같은 값을 쓴다 */
export const computeSegmentGrades = (profile: ProfileSample[]): number[] =>
  profile.slice(0, -1).map((_, index) => computeGradeAt(profile, index));

/** 경사 구간 판정: 완만 <8% / 보통 8–15% / 가파름 15–25% / 급경사 ≥25% (부호 무시) */
export const classifyGrade = (gradePercent: number): GradeBand => {
  const magnitude = Math.abs(gradePercent);

  if (magnitude < 8) {
    return GradeBand.GENTLE;
  }

  if (magnitude < 15) {
    return GradeBand.MODERATE;
  }

  if (magnitude < 25) {
    return GradeBand.STEEP;
  }

  return GradeBand.SEVERE;
};
