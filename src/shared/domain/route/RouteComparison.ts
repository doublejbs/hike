import type { ElevatedPoint } from '../../model/GeoPoint';
import type { ProfileSample } from '../../model/ProfileSample';
import type { RouteComparisonRow } from '../../model/RouteComparison';
import { RouteComparisonIssue } from '../../model/RouteComparisonIssue';
import { RouteComparisonMetric } from '../../model/RouteComparisonMetric';
import { computeEffort } from './DifficultyRater';
import { hasPathElevation } from './PathElevation';
import { buildProfile } from './ProfileBuilder';
import { computeRouteStats } from './RouteStats';
import { findSteepSections, summarizeSteepSections } from './SlopeAnalysis';

const MIN_SAMPLES = 2;

/** 프로파일 하나의 비교 항목 값 (RouteComparisonMetric 순서) */
const measureProfile = (profile: ProfileSample[]): Record<RouteComparisonMetric, number> => {
  const stats = computeRouteStats(profile);
  const steep = summarizeSteepSections(findSteepSections(profile));

  return {
    [RouteComparisonMetric.DISTANCE]: stats.distance,
    [RouteComparisonMetric.ASCENT]: stats.ascent,
    [RouteComparisonMetric.DESCENT]: stats.descent,
    [RouteComparisonMetric.MAX_ELEVATION]: stats.maxElevation,
    [RouteComparisonMetric.AVERAGE_GRADE]: stats.averageGrade,
    [RouteComparisonMetric.MAX_GRADE]: stats.maxGrade,
    [RouteComparisonMetric.DURATION]: stats.durationSeconds,
    [RouteComparisonMetric.EFFORT]: computeEffort(stats.distance, stats.ascent),
    [RouteComparisonMetric.STEEP_DISTANCE]: steep.upLength + steep.downLength,
  };
};

/** 저장 계획을 비교할 수 없는 까닭. 비교할 수 있으면 null */
export const findRouteComparisonIssue = (
  otherPath: readonly ElevatedPoint[],
): RouteComparisonIssue | null => {
  if (otherPath.length < MIN_SAMPLES) {
    return RouteComparisonIssue.SHORT_PATH;
  }

  return hasPathElevation(otherPath) ? null : RouteComparisonIssue.NO_ELEVATION;
};

/**
 * 지금 경로와 저장한 다른 계획 하나를 수치로 비교한다 (F29-D).
 * 비교 계획은 저장된 path(고도 포함)로 프로파일을 만들어 계산한다 — 고도를 다시 받지 않는다.
 * 난이도 등급은 비교하지 않는다(저장된 계획에는 등산로 등급이 없다) — 부담 지수로 대신한다.
 * 평균·최대 경사는 RouteStats 값(20 m 조각 기준, KPI와 같은 값)이다 — 급경사 표의 구간 순경사·창 경사와 정의가 다르다.
 * 지금 경로 표본이 2개 미만이거나 비교 계획에 까닭(findRouteComparisonIssue — 표본 부족·고도 없음)이 있으면 null
 */
export const compareRoutes = (
  currentProfile: ProfileSample[],
  otherPath: ElevatedPoint[],
): RouteComparisonRow[] | null => {
  if (currentProfile.length < MIN_SAMPLES || findRouteComparisonIssue(otherPath) !== null) {
    return null;
  }

  const otherProfile = buildProfile(
    otherPath,
    otherPath.map((point) => point.elevation),
  );
  const current = measureProfile(currentProfile);
  const other = measureProfile(otherProfile);

  return Object.values(RouteComparisonMetric).map((metric) => ({
    metric,
    current: current[metric],
    other: other[metric],
    difference: current[metric] - other[metric],
  }));
};
