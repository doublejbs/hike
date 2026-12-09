import { describe, expect, it } from 'vitest';
import { GradeBand } from '@shared/model/GradeBand';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { classifyGrade, computeSegmentGrades } from '@shared/domain/route/Grade';
import { computeSlopeDistribution } from '@shared/domain/route/SlopeAnalysis';
import { buildChartGeometry } from '@renderer/ui/profile/ProfileChartGeometry';

/** 20 m 간격 표본 (고도 리터럴) */
const makeProfile = (elevations: number[], step = 20): ProfileSample[] =>
  elevations.map((elevation, index) => ({
    point: { lng: 127, lat: 37 + index * 0.001 },
    distance: index * step,
    elevation,
  }));

/**
 * 오르막 10% 80 m → 정상 부근 → 내리막. 앞뒤 2표본 창 경사:
 * 조각 0–3: +10%, 4: +2.5%, 5: −5%, 6: −12.5%, 7–9: −20%
 */
const MIXED_PROFILE = makeProfile([0, 2, 4, 6, 8, 10, 6, 2, -2, -6, -10]);

describe('computeSlopeDistribution — 경사 분포 (F29-A)', () => {
  it('구간·방향별 거리를 더하고 구간 4개를 완만→급경사 순서로 돌려준다 (거리 0인 구간 포함)', () => {
    const distribution = computeSlopeDistribution(MIXED_PROFILE);

    expect(distribution?.totalDistance).toBe(200);
    expect(distribution?.bands).toEqual([
      { band: GradeBand.GENTLE, upDistance: 20, downDistance: 20, distance: 40, share: 0.2 },
      { band: GradeBand.MODERATE, upDistance: 80, downDistance: 20, distance: 100, share: 0.5 },
      { band: GradeBand.STEEP, upDistance: 0, downDistance: 60, distance: 60, share: 0.3 },
      { band: GradeBand.SEVERE, upDistance: 0, downDistance: 0, distance: 0, share: 0 },
    ]);
  });

  it('share 합은 1이다', () => {
    const distribution = computeSlopeDistribution(MIXED_PROFILE);
    const total = distribution?.bands.reduce((sum, band) => sum + band.share, 0);

    expect(total).toBeCloseTo(1, 10);
  });

  it('경계값: 정확히 8·15·25%는 위 구간이다 (부호 무시)', () => {
    expect(classifyGrade(7.99)).toBe(GradeBand.GENTLE);
    expect(classifyGrade(8)).toBe(GradeBand.MODERATE);
    expect(classifyGrade(15)).toBe(GradeBand.STEEP);
    expect(classifyGrade(25)).toBe(GradeBand.SEVERE);
    expect(classifyGrade(-25)).toBe(GradeBand.SEVERE);
    expect(classifyGrade(-8)).toBe(GradeBand.MODERATE);
  });

  it('경사가 정확히 25%인 경로는 모두 급경사 오르막이다', () => {
    const distribution = computeSlopeDistribution(makeProfile([100, 105, 110, 115, 120]));

    expect(distribution?.bands[3]).toEqual({
      band: GradeBand.SEVERE,
      upDistance: 80,
      downDistance: 0,
      distance: 80,
      share: 1,
    });
  });

  it('평지(경사 0)는 오르막으로 센다', () => {
    const distribution = computeSlopeDistribution(makeProfile([100, 100, 100]));

    expect(distribution?.bands[0]).toEqual({
      band: GradeBand.GENTLE,
      upDistance: 40,
      downDistance: 0,
      distance: 40,
      share: 1,
    });
  });

  it('길이 0 조각은 건너뛴다', () => {
    const profile: ProfileSample[] = [
      { point: { lng: 127, lat: 37 }, distance: 0, elevation: 100 },
      { point: { lng: 127, lat: 37.001 }, distance: 20, elevation: 100 },
      { point: { lng: 127, lat: 37.001 }, distance: 20, elevation: 100 },
      { point: { lng: 127, lat: 37.002 }, distance: 40, elevation: 100 },
    ];
    const distribution = computeSlopeDistribution(profile);

    expect(distribution?.totalDistance).toBe(40);
    expect(distribution?.bands[0]?.upDistance).toBe(40);
  });

  it('표본이 2개 미만이거나 전체 거리가 0이면 null', () => {
    expect(computeSlopeDistribution([])).toBeNull();
    expect(computeSlopeDistribution(makeProfile([100]))).toBeNull();
    expect(computeSlopeDistribution(makeProfile([100, 120, 140], 0))).toBeNull();
  });

  it('고도 프로파일 차트(buildChartGeometry)와 조각 순서대로 같은 구간 판정을 쓴다', () => {
    const geometry = buildChartGeometry(MIXED_PROFILE, 600, 200);
    // 차트 선 하나("M p0 L p1 L p2…")의 L 개수가 그 선에 든 조각 수다
    const chartSegmentBands = (geometry?.segments ?? []).flatMap((segment) =>
      Array.from({ length: segment.d.split(' L').length - 1 }, () => segment.band),
    );
    const distribution = computeSlopeDistribution(MIXED_PROFILE);
    const chartDistances = distribution?.bands.map(
      ({ band }) => chartSegmentBands.filter((chartBand) => chartBand === band).length * 20,
    );

    expect(chartSegmentBands).toEqual([
      GradeBand.MODERATE,
      GradeBand.MODERATE,
      GradeBand.MODERATE,
      GradeBand.MODERATE,
      GradeBand.GENTLE,
      GradeBand.GENTLE,
      GradeBand.MODERATE,
      GradeBand.STEEP,
      GradeBand.STEEP,
      GradeBand.STEEP,
    ]);
    expect(computeSegmentGrades(MIXED_PROFILE).map(classifyGrade)).toEqual(chartSegmentBands);
    expect(chartDistances).toEqual(distribution?.bands.map((band) => band.distance));
  });
});
