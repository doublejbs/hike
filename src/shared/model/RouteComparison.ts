import type { RouteComparisonMetric } from './RouteComparisonMetric';

/** 경로 비교 한 항목 (F29-D) */
export interface RouteComparisonRow {
  metric: RouteComparisonMetric;
  /** 지금 경로 값 */
  current: number;
  /** 비교 계획 값 */
  other: number;
  /** 현재 − 비교 */
  difference: number;
}
