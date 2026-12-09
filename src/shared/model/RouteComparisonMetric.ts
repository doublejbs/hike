/** 경로 비교 항목 (F29-D) — 선언 순서가 표 순서다 */
export enum RouteComparisonMetric {
  /** 거리 (m) */
  DISTANCE = 'DISTANCE',
  /** 누적 상승 (m) */
  ASCENT = 'ASCENT',
  /** 누적 하강 (m) */
  DESCENT = 'DESCENT',
  /** 최고 고도 (m) */
  MAX_ELEVATION = 'MAX_ELEVATION',
  /** 평균 경사 (%) */
  AVERAGE_GRADE = 'AVERAGE_GRADE',
  /** 최대 경사 (%) */
  MAX_GRADE = 'MAX_GRADE',
  /** 예상 시간 (초, Tobler·휴식 제외) */
  DURATION = 'DURATION',
  /** 부담 지수 */
  EFFORT = 'EFFORT',
  /** 급경사 거리 (m, 오르막 + 내리막) */
  STEEP_DISTANCE = 'STEEP_DISTANCE',
}
