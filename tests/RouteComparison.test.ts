import { describe, expect, it } from 'vitest';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { RouteComparisonIssue } from '@shared/model/RouteComparisonIssue';
import { RouteComparisonMetric } from '@shared/model/RouteComparisonMetric';
import { compareRoutes, findRouteComparisonIssue } from '@shared/domain/route/RouteComparison';

/** 자오선 위 1° 거리 (m) — 하버사인 거리 20 m 간격 좌표를 만들기 위한 값 */
const METERS_PER_DEGREE = 111_195.0797;

/**
 * 지금 경로: 300 m, 60% 오르막 3조각 → 평지 3조각 → 60% 오르막 3조각.
 * 누적 상승 72 m, 최고 172 m, 평균 경사 24%, 최대 60%, Tobler 829.06초, 부담 지수 1.02, 급경사 200 m
 */
const CURRENT_PROFILE: ProfileSample[] = [
  100, 100, 100, 100, 112, 124, 136, 136, 136, 136, 148, 160, 172, 172, 172, 172,
].map((elevation, index) => ({
  point: { lng: 127, lat: 37 + index * 0.001 },
  distance: index * 20,
  elevation,
}));

/** 비교 계획: 평지 200 m (20 m 간격 11점), Tobler 142.95초, 부담 지수 0.2 */
const FLAT_PATH: ElevatedPoint[] = Array.from({ length: 11 }, (_, index) => ({
  lng: 127.1,
  lat: 37 + (index * 20) / METERS_PER_DEGREE,
  elevation: 100,
}));

describe('compareRoutes — 경로 비교 (F29-D)', () => {
  it('항목을 정해진 순서로 돌려준다', () => {
    expect(compareRoutes(CURRENT_PROFILE, FLAT_PATH)?.map((row) => row.metric)).toEqual([
      RouteComparisonMetric.DISTANCE,
      RouteComparisonMetric.ASCENT,
      RouteComparisonMetric.DESCENT,
      RouteComparisonMetric.MAX_ELEVATION,
      RouteComparisonMetric.AVERAGE_GRADE,
      RouteComparisonMetric.MAX_GRADE,
      RouteComparisonMetric.DURATION,
      RouteComparisonMetric.EFFORT,
      RouteComparisonMetric.STEEP_DISTANCE,
    ]);
  });

  it('현재·비교 값과 차이(현재 − 비교) — 비교 계획은 저장된 path의 고도로 계산한다', () => {
    const rows = compareRoutes(CURRENT_PROFILE, FLAT_PATH) ?? [];
    const expected: Array<[RouteComparisonMetric, number, number, number]> = [
      [RouteComparisonMetric.DISTANCE, 300, 200, 100],
      [RouteComparisonMetric.ASCENT, 72, 0, 72],
      [RouteComparisonMetric.DESCENT, 0, 0, 0],
      [RouteComparisonMetric.MAX_ELEVATION, 172, 100, 72],
      [RouteComparisonMetric.AVERAGE_GRADE, 24, 0, 24],
      [RouteComparisonMetric.MAX_GRADE, 60, 0, 60],
      [RouteComparisonMetric.DURATION, 829.0648, 142.9495, 686.1152],
      [RouteComparisonMetric.EFFORT, 1.02, 0.2, 0.82],
      [RouteComparisonMetric.STEEP_DISTANCE, 200, 0, 200],
    ];

    expect(rows).toHaveLength(expected.length);

    expected.forEach(([metric, current, other, difference], index) => {
      const row = rows[index];

      expect(row?.metric).toBe(metric);
      expect(row?.current).toBeCloseTo(current, 3);
      expect(row?.other).toBeCloseTo(other, 3);
      expect(row?.difference).toBeCloseTo(difference, 3);
    });
  });

  it('비교 계획의 path 표본이 2개 미만이면 null', () => {
    expect(compareRoutes(CURRENT_PROFILE, [])).toBeNull();
    expect(compareRoutes(CURRENT_PROFILE, FLAT_PATH.slice(0, 1))).toBeNull();
  });

  it('인자를 바꾸면 차이가 음수다 (지금 경로가 평지, 비교 계획이 오르막)', () => {
    const flatProfile: ProfileSample[] = Array.from({ length: 11 }, (_, index) => ({
      point: { lng: 127, lat: 37 + index * 0.001 },
      distance: index * 20,
      elevation: 100,
    }));
    // 60% 오르막 3조각 → 평지 4조각 → 60% 오르막 3조각 (320 m, 급경사 80 m 두 곳 — 틈 60 m라 합쳐지지 않는다)
    const hillyPath: ElevatedPoint[] = [
      100, 100, 100, 100, 112, 124, 136, 136, 136, 136, 136, 148, 160, 172, 172, 172, 172,
    ].map((elevation, index) => ({ lng: 127.1, lat: 37 + (index * 20) / METERS_PER_DEGREE, elevation }));
    const rows = compareRoutes(flatProfile, hillyPath) ?? [];
    const differences = Object.fromEntries(rows.map((row) => [row.metric, row.difference]));

    expect(differences[RouteComparisonMetric.DISTANCE]).toBeCloseTo(-120, 3);
    expect(differences[RouteComparisonMetric.ASCENT]).toBeCloseTo(-72, 3);
    expect(differences[RouteComparisonMetric.MAX_GRADE]).toBeCloseTo(-60, 3);
    expect(differences[RouteComparisonMetric.DURATION]).toBeCloseTo(-700.4102, 3);
    expect(differences[RouteComparisonMetric.EFFORT]).toBeCloseTo(-0.84, 3);
    expect(differences[RouteComparisonMetric.STEEP_DISTANCE]).toBeCloseTo(-160, 3);
  });

  it('비교 계획의 고도가 모두 0이면(고도 없이 저장됨) 비교하지 않는다', () => {
    const noElevationPath = FLAT_PATH.map((point) => ({ ...point, elevation: 0 }));

    expect(compareRoutes(CURRENT_PROFILE, noElevationPath)).toBeNull();
  });

  it('비교할 수 없는 까닭: 표본 부족과 고도 없음을 구분한다', () => {
    expect(findRouteComparisonIssue(FLAT_PATH.slice(0, 1))).toBe(RouteComparisonIssue.SHORT_PATH);
    expect(findRouteComparisonIssue(FLAT_PATH.map((point) => ({ ...point, elevation: 0 })))).toBe(
      RouteComparisonIssue.NO_ELEVATION,
    );
    expect(findRouteComparisonIssue(FLAT_PATH)).toBeNull();
  });

  it('지금 경로 프로파일이 2개 미만이어도 null', () => {
    expect(compareRoutes(CURRENT_PROFILE.slice(0, 1), FLAT_PATH)).toBeNull();
  });
});
