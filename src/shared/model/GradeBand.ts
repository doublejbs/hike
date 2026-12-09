/** 경사도 구간 (<8% / 8–15% / 15–25% / ≥25%) — 경계값은 위 구간 (classifyGrade) */
export enum GradeBand {
  GENTLE = 'gentle',
  MODERATE = 'moderate',
  STEEP = 'steep',
  SEVERE = 'severe',
}
