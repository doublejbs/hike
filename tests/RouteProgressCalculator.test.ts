import { describe, expect, it } from 'vitest';
import {
  computeRouteProgress,
  createRouteProgressIndex,
  PROGRESS_JUMP_TOLERANCE_METERS,
  PROGRESS_LOOKAHEAD_METERS,
  PROGRESS_LOOKBEHIND_METERS,
  type RouteProgressIndex,
} from '@shared/domain/field/RouteProgressCalculator';
import { estimateDuration } from '@shared/domain/route/HikingTime';
import { computeRouteStats } from '@shared/domain/route/RouteStats';
import type { ElevatedPoint, GeoPoint } from '@shared/model/GeoPoint';
import type { ProfileSample } from '@shared/model/ProfileSample';

/** 위도 1°의 거리 (m). GeoMath의 지구 반지름 기준 */
const METERS_PER_DEGREE_LAT = (6371008.8 * Math.PI) / 180;
const ORIGIN: GeoPoint = { lng: 127, lat: 37.5 };
const NOW_MS = Date.parse('2026-10-10T01:00:00Z');
/** 거리 비교 허용 오차 (m) */
const TOLERANCE_METERS = 0.5;

/** ORIGIN에서 북쪽 north m, 동쪽 east m 떨어진 점 */
const offset = (north: number, east = 0): GeoPoint => ({
  lng: ORIGIN.lng + east / (METERS_PER_DEGREE_LAT * Math.cos(ORIGIN.lat * (Math.PI / 180))),
  lat: ORIGIN.lat + north / METERS_PER_DEGREE_LAT,
});

const elevated = (north: number, east: number, elevation: number): ElevatedPoint => ({
  ...offset(north, east),
  elevation,
});

const toProfile = (samples: [number, number][]): ProfileSample[] =>
  samples.map(([distance, elevation]) => ({ point: ORIGIN, distance, elevation }));

const requireIndex = (path: ElevatedPoint[]): RouteProgressIndex => {
  const index = createRouteProgressIndex(path);

  if (!index) {
    throw new Error('경로 색인을 만들지 못했습니다.');
  }

  return index;
};

// 북쪽 직선 1,500 m: 0–500 m 100→150 m 오르막, 500–1,000 m 평지, 1,000–1,500 m 150→120 m 내리막
const STRAIGHT_PATH: ElevatedPoint[] = [
  elevated(0, 0, 100),
  elevated(500, 0, 150),
  elevated(1000, 0, 150),
  elevated(1500, 0, 120),
];

describe('RouteProgressCalculator', () => {
  it('상수는 −200 m ~ +1,000 m 우선 범위와 30 m 허용 오차다', () => {
    expect(PROGRESS_LOOKBEHIND_METERS).toBe(200);
    expect(PROGRESS_LOOKAHEAD_METERS).toBe(1_000);
    expect(PROGRESS_JUMP_TOLERANCE_METERS).toBe(30);
  });

  it('유효한 점이 2개 미만이면 null이다', () => {
    expect(createRouteProgressIndex([])).toBeNull();
    expect(createRouteProgressIndex([elevated(0, 0, 100)])).toBeNull();
    expect(createRouteProgressIndex([elevated(0, 0, 100), { ...offset(100), elevation: Number.NaN }])).toBeNull();
    expect(createRouteProgressIndex([elevated(0, 0, 100), { lng: Number.NaN, lat: 37, elevation: 0 }])).toBeNull();
  });

  it('직선 경로에서 진행 거리·남은 거리·남은 오르막·내리막을 계산한다', () => {
    const index = requireIndex(STRAIGHT_PATH);
    const progress = computeRouteProgress(index, offset(250), null, NOW_MS);

    expect(progress.distanceAlong).toBeCloseTo(250, 0);
    expect(progress.distanceToRoute).toBeLessThan(TOLERANCE_METERS);
    expect(progress.fraction).toBeCloseTo(250 / 1500, 3);
    expect(progress.remainingDistance).toBeCloseTo(1250, 0);
    // 지나온 반 구간(100→125 m)을 뺀 나머지 오르막 25 m, 내리막 30 m
    expect(progress.remainingAscent).toBeCloseTo(25, 1);
    expect(progress.remainingDescent).toBeCloseTo(30, 1);
  });

  describe('경로 고도 (elevation)', () => {
    it('구간 중간에서는 양 끝 꼭짓점 고도를 선형 보간한다', () => {
      const index = requireIndex(STRAIGHT_PATH);

      // 0–500 m 100→150 m 오르막의 절반
      expect(computeRouteProgress(index, offset(250), null, NOW_MS).elevation).toBeCloseTo(125, 1);
      // 1,000–1,500 m 150→120 m 내리막의 1/5
      expect(computeRouteProgress(index, offset(1100), 1000, NOW_MS).elevation).toBeCloseTo(144, 1);
    });

    it('출발점에서는 첫 꼭짓점 고도다', () => {
      const index = requireIndex(STRAIGHT_PATH);

      expect(computeRouteProgress(index, offset(0), null, NOW_MS).elevation).toBeCloseTo(100, 5);
      // 출발점보다 뒤(남쪽)도 첫 꼭짓점 고도
      expect(computeRouteProgress(index, offset(-100), null, NOW_MS).elevation).toBeCloseTo(100, 5);
    });

    it('도착점과 끝을 지난 위치에서는 마지막 꼭짓점 고도다', () => {
      const index = requireIndex(STRAIGHT_PATH);

      expect(computeRouteProgress(index, offset(1500), 1400, NOW_MS).elevation).toBeCloseTo(120, 5);
      expect(computeRouteProgress(index, offset(1700), 1400, NOW_MS).elevation).toBeCloseTo(120, 5);
    });

    it('고도가 없는 꼭짓점은 걸러진 색인 기준으로 보간한다', () => {
      const index = requireIndex([
        elevated(0, 0, 100),
        { ...offset(500), elevation: Number.NaN },
        elevated(1000, 0, 200),
      ]);

      expect(computeRouteProgress(index, offset(500), null, NOW_MS).elevation).toBeCloseTo(150, 1);
    });
  });

  it('남은 예상 시간은 진행 지점 이후 프로파일의 estimateDuration과 같고, 도착 시각은 현재 + 남은 시간이다', () => {
    const index = requireIndex(STRAIGHT_PATH);
    const progress = computeRouteProgress(index, offset(250), null, NOW_MS);
    const expected = estimateDuration(
      toProfile([
        [250, 125],
        [500, 150],
        [1000, 150],
        [1500, 120],
      ]),
    );

    expect(progress.remainingDurationSeconds).toBeCloseTo(expected, -1);
    expect(progress.arrivalMs).toBeCloseTo(NOW_MS + progress.remainingDurationSeconds * 1000, 0);
  });

  it('출발점에서는 남은 값이 계획 전체 통계와 같다', () => {
    const index = requireIndex(STRAIGHT_PATH);
    const progress = computeRouteProgress(index, offset(0), null, NOW_MS);
    const stats = computeRouteStats(
      toProfile([
        [0, 100],
        [500, 150],
        [1000, 150],
        [1500, 120],
      ]),
    );

    expect(progress.fraction).toBe(0);
    expect(progress.remainingDistance).toBeCloseTo(stats.distance, 0);
    expect(progress.remainingAscent).toBeCloseTo(stats.ascent, 1);
    expect(progress.remainingDescent).toBeCloseTo(stats.descent, 1);
    expect(progress.remainingDurationSeconds).toBeCloseTo(stats.durationSeconds, -1);
  });

  it('꺾인 경로에서 진행 거리와 남은 오르막을 계산한다', () => {
    // 북쪽 500 m(100→200 m) 뒤 동쪽 500 m(200→300 m)
    const index = requireIndex([elevated(0, 0, 100), elevated(500, 0, 200), elevated(500, 500, 300)]);
    const progress = computeRouteProgress(index, offset(500, 200), null, NOW_MS);

    expect(progress.distanceAlong).toBeCloseTo(700, 0);
    expect(progress.distanceToRoute).toBeLessThan(TOLERANCE_METERS);
    expect(progress.remainingDistance).toBeCloseTo(300, 0);
    expect(progress.remainingAscent).toBeCloseTo(60, 0);
    expect(progress.remainingDescent).toBeCloseTo(0, 5);
  });

  it('경로 밖 위치는 경로까지 거리를 잰다', () => {
    const index = requireIndex(STRAIGHT_PATH);
    const progress = computeRouteProgress(index, offset(250, 40), null, NOW_MS);

    expect(progress.distanceAlong).toBeCloseTo(250, 0);
    expect(progress.distanceToRoute).toBeCloseTo(40, 0);
  });

  it('끝을 지나면 진행률 1, 남은 값 0, 도착 시각은 현재다', () => {
    const index = requireIndex(STRAIGHT_PATH);
    const progress = computeRouteProgress(index, offset(1700), 1400, NOW_MS);

    expect(progress.fraction).toBe(1);
    expect(progress.distanceToRoute).toBeCloseTo(200, 0);
    expect(progress.remainingDistance).toBeCloseTo(0, 5);
    expect(progress.remainingAscent).toBeCloseTo(0, 5);
    expect(progress.remainingDescent).toBeCloseTo(0, 5);
    expect(progress.remainingDurationSeconds).toBeCloseTo(0, 5);
    expect(progress.arrivalMs).toBeCloseTo(NOW_MS, 0);
  });

  describe('왕복 경로', () => {
    // 북쪽 1,000 m 올라갔다가 같은 길로 내려온다 (총 2,000 m)
    const OUT_AND_BACK: ElevatedPoint[] = [elevated(0, 0, 100), elevated(1000, 0, 300), elevated(0, 0, 100)];

    it('직전 진행이 귀로면 겹치는 지점을 귀로로 잡는다', () => {
      const index = requireIndex(OUT_AND_BACK);
      const progress = computeRouteProgress(index, offset(300), 1650, NOW_MS);

      expect(progress.distanceAlong).toBeCloseTo(1700, 0);
      expect(progress.remainingDistance).toBeCloseTo(300, 0);
      expect(progress.remainingAscent).toBeCloseTo(0, 5);
      expect(progress.remainingDescent).toBeCloseTo(60, 0);
    });

    it('직전 진행이 가는 길이면 가는 길로 잡는다', () => {
      const index = requireIndex(OUT_AND_BACK);
      const progress = computeRouteProgress(index, offset(320), 300, NOW_MS);

      expect(progress.distanceAlong).toBeCloseTo(320, 0);
      expect(progress.remainingAscent).toBeCloseTo(136, 0);
    });

    it('범위 밖 구간이 30 m 미만으로 더 가까우면 범위 안을 유지한다', () => {
      // 가는 길과 20 m 떨어진 평행한 귀로
      const index = requireIndex([
        elevated(0, 0, 100),
        elevated(1000, 0, 300),
        elevated(1000, 20, 300),
        elevated(0, 20, 100),
      ]);
      // 가는 길에서 2 m, 귀로에서 18 m
      const progress = computeRouteProgress(index, offset(300, 2), 1700, NOW_MS);

      expect(progress.distanceAlong).toBeCloseTo(1720, 0);
      expect(progress.distanceToRoute).toBeCloseTo(18, 0);
    });
  });

  it('범위 밖 구간이 30 m 이상 가까우면 범위 밖을 택한다', () => {
    const index = requireIndex([elevated(0, 0, 100), elevated(3000, 0, 400), elevated(3000, 1000, 400)]);
    const progress = computeRouteProgress(index, offset(2500), 100, NOW_MS);

    expect(progress.distanceAlong).toBeCloseTo(2500, 0);
    expect(progress.distanceToRoute).toBeLessThan(TOLERANCE_METERS);
  });

  it('직전 진행 거리가 없으면 경로 전체에서 가장 가까운 구간을 택한다', () => {
    const index = requireIndex([elevated(0, 0, 100), elevated(3000, 0, 400), elevated(3000, 1000, 400)]);
    const progress = computeRouteProgress(index, offset(3010, 600), null, NOW_MS);

    expect(progress.distanceAlong).toBeCloseTo(3600, 0);
    expect(progress.distanceToRoute).toBeCloseTo(10, 0);
  });

  it('숫자가 아닌 점은 건너뛰고 색인을 만든다', () => {
    const index = requireIndex([
      elevated(0, 0, 100),
      { lng: Number.NaN, lat: 0, elevation: 0 },
      elevated(1000, 0, 200),
    ]);
    const progress = computeRouteProgress(index, offset(500), null, NOW_MS);

    expect(progress.distanceAlong).toBeCloseTo(500, 0);
    expect(progress.remainingDistance).toBeCloseTo(500, 0);
  });

  it('1만 점 경로에서도 빠르게 계산한다', () => {
    const path = Array.from({ length: 10_000 }, (_, i) => elevated(i * 2, 0, 100 + Math.sin(i / 50) * 30));
    const index = requireIndex(path);
    const start = performance.now();
    let previous: number | null = null;

    for (let i = 0; i < 100; i += 1) {
      previous = computeRouteProgress(index, offset(i * 100, 5), previous, NOW_MS).distanceAlong;
    }

    expect(previous).toBeCloseTo(9900, 0);
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});
