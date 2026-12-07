import { describe, expect, it } from 'vitest';
import { rateDifficulty } from '@shared/domain/route/DifficultyRater';
import { computeToblerSpeed, estimateDuration } from '@shared/domain/route/HikingTime';
import { computeRouteStats } from '@shared/domain/route/RouteStats';
import { DifficultyGrade } from '@shared/model/DifficultyGrade';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { SacScale } from '@shared/model/SacScale';

const makeProfile = (pairs: Array<[number, number]>): ProfileSample[] =>
  pairs.map(([distance, elevation]) => ({ point: { lng: 127, lat: 37 }, distance, elevation }));

describe('HikingTime', () => {
  it('Tobler 속도: -5% 내리막에서 최대 6km/h, 평지 약 5.04km/h', () => {
    expect(computeToblerSpeed(-0.05)).toBeCloseTo(6, 9);
    expect(computeToblerSpeed(0)).toBeCloseTo(5.036, 2);
    expect(computeToblerSpeed(0.3)).toBeLessThan(2);
    expect(computeToblerSpeed(-0.4)).toBeLessThan(computeToblerSpeed(-0.05));
  });

  it('평지 5.036km는 약 1시간이다', () => {
    const duration = estimateDuration(makeProfile([[0, 100], [5036, 100]]));

    expect(duration).toBeGreaterThan(3590);
    expect(duration).toBeLessThan(3610);
  });

  it('오르막이 평지보다 오래 걸리고, 표본이 2개 미만이면 0이다', () => {
    const flat = estimateDuration(makeProfile([[0, 100], [1000, 100]]));
    const uphill = estimateDuration(makeProfile([[0, 100], [1000, 400]]));

    expect(uphill).toBeGreaterThan(flat * 2);
    expect(estimateDuration(makeProfile([[0, 100]]))).toBe(0);
    expect(estimateDuration([])).toBe(0);
  });
});

describe('RouteStats', () => {
  it('거리·상승·하강·최고·최저를 계산한다', () => {
    const stats = computeRouteStats(makeProfile([[0, 100], [1000, 200], [2000, 150]]));

    expect(stats.distance).toBe(2000);
    expect(stats.ascent).toBe(100);
    expect(stats.descent).toBe(50);
    expect(stats.maxElevation).toBe(200);
    expect(stats.minElevation).toBe(100);
    expect(stats.maxGrade).toBeCloseTo(10, 6);
    expect(stats.averageGrade).toBeCloseTo(7.5, 6);
    expect(stats.durationSeconds).toBeGreaterThan(0);
  });

  it('3m 미만의 고도 노이즈는 누적 상승·하강에 넣지 않는다', () => {
    const stats = computeRouteStats(makeProfile([[0, 100], [20, 101.5], [40, 100], [60, 102], [80, 100]]));

    expect(stats.ascent).toBe(0);
    expect(stats.descent).toBe(0);
  });

  it('노이즈가 섞인 꾸준한 오르막은 순 상승을 유지한다', () => {
    const stats = computeRouteStats(
      makeProfile([[0, 100], [20, 104], [40, 103], [60, 108], [80, 107], [100, 112]]),
    );

    expect(stats.ascent).toBeGreaterThanOrEqual(10);
    expect(stats.ascent).toBeLessThanOrEqual(12);
    expect(stats.descent).toBe(0);
  });

  it('DEM 결측으로 생긴 비정상 경사(15m에 640m 상승)도 시간을 유한하게 두고, 경사 1로 제한한 상한을 넘지 않는다', () => {
    const profile = makeProfile([[0, -20], [15, 620]]);
    const walkingSpeedAtMaxSlope = (computeToblerSpeed(1) * 1000) / 3600;
    const maxDuration = 15 / walkingSpeedAtMaxSlope;
    const duration = estimateDuration(profile);

    expect(Number.isFinite(duration)).toBe(true);
    expect(duration).toBeLessThanOrEqual(maxDuration + 1e-9);
    expect(computeRouteStats(profile).durationSeconds).toBeLessThanOrEqual(maxDuration + 1e-9);
  });

  it('DEM 결측 구간이 있어도 경사 통계는 원래 값을 유지한다', () => {
    const stats = computeRouteStats(makeProfile([[0, -20], [15, 620]]));

    expect(stats.maxGrade).toBeCloseTo((640 / 15) * 100, 6);
    expect(stats.ascent).toBe(640);
  });

  it('표본이 없으면 모두 0이다', () => {
    expect(computeRouteStats([])).toEqual({
      distance: 0,
      ascent: 0,
      descent: 0,
      maxElevation: 0,
      minElevation: 0,
      averageGrade: 0,
      maxGrade: 0,
      durationSeconds: 0,
    });
  });
});

describe('DifficultyRater', () => {
  // effort = 거리(km) + 누적상승(m)/100 → <8 쉬움, <16 보통, <28 어려움, 그 이상 전문가
  it('거리와 누적 상승으로 등급을 매긴다', () => {
    expect(rateDifficulty({ distance: 3000, ascent: 200 })).toBe(DifficultyGrade.EASY);
    expect(rateDifficulty({ distance: 8000, ascent: 600 })).toBe(DifficultyGrade.MODERATE);
    expect(rateDifficulty({ distance: 12000, ascent: 1000 })).toBe(DifficultyGrade.HARD);
    expect(rateDifficulty({ distance: 20000, ascent: 1800 })).toBe(DifficultyGrade.EXPERT);
  });

  it('sac_scale이 높으면 최소 등급을 끌어올린다', () => {
    const short = { distance: 2000, ascent: 100 };

    expect(rateDifficulty({ ...short, maxSacScale: SacScale.HIKING })).toBe(DifficultyGrade.EASY);
    expect(rateDifficulty({ ...short, maxSacScale: SacScale.MOUNTAIN_HIKING })).toBe(DifficultyGrade.MODERATE);
    expect(rateDifficulty({ ...short, maxSacScale: SacScale.DEMANDING_MOUNTAIN_HIKING })).toBe(DifficultyGrade.HARD);
    expect(rateDifficulty({ ...short, maxSacScale: SacScale.ALPINE_HIKING })).toBe(DifficultyGrade.EXPERT);
  });
});
