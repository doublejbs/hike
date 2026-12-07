import { describe, expect, it } from 'vitest';
import {
  computeBearing,
  computeDistance,
  computeDistanceToPath,
  computeDistanceToSegment,
  computePathLength,
  interpolatePoint,
  locateAlongPath,
  projectOntoSegment,
  resamplePath,
} from '@shared/domain/geo/GeoMath';

const ORIGIN = { lng: 127, lat: 37 };
const NORTH = { lng: 127, lat: 38 };
const EAST = { lng: 128, lat: 37 };

describe('GeoMath', () => {
  it('위도 1도 거리는 약 111.2km다', () => {
    expect(computeDistance(ORIGIN, NORTH)).toBeGreaterThan(111_000);
    expect(computeDistance(ORIGIN, NORTH)).toBeLessThan(111_400);
  });

  it('같은 점의 거리는 0이다', () => {
    expect(computeDistance(ORIGIN, ORIGIN)).toBe(0);
  });

  it('방위각은 북 0°, 동 약 90°, 남 180°, 0–360 범위다', () => {
    expect(computeBearing(ORIGIN, NORTH)).toBeCloseTo(0, 5);
    expect(computeBearing(ORIGIN, EAST)).toBeGreaterThan(89);
    expect(computeBearing(ORIGIN, EAST)).toBeLessThan(90.5);
    expect(computeBearing(NORTH, ORIGIN)).toBeCloseTo(180, 5);
    expect(computeBearing(EAST, ORIGIN)).toBeGreaterThan(269);
    expect(computeBearing(EAST, ORIGIN)).toBeLessThan(271);
  });

  it('두 점 사이를 선형 보간한다', () => {
    expect(interpolatePoint(ORIGIN, NORTH, 0)).toEqual(ORIGIN);
    expect(interpolatePoint(ORIGIN, NORTH, 1)).toEqual(NORTH);
    expect(interpolatePoint(ORIGIN, NORTH, 0.25).lat).toBeCloseTo(37.25, 9);
  });

  it('경로 길이는 구간 거리의 합이다', () => {
    const length = computePathLength([ORIGIN, NORTH, ORIGIN]);

    expect(length).toBeCloseTo(computeDistance(ORIGIN, NORTH) * 2, 6);
    expect(computePathLength([])).toBe(0);
    expect(computePathLength([ORIGIN])).toBe(0);
  });

  it('리샘플링은 시작·끝점을 보존하고 간격이 step 이하다', () => {
    const path = [ORIGIN, { lng: 127, lat: 37.01 }];
    const resampled = resamplePath(path, 100);

    expect(resampled[0]).toEqual(ORIGIN);
    expect(resampled.at(-1)).toEqual(path[1]);
    expect(resampled.length).toBeGreaterThanOrEqual(12);

    for (let i = 1; i < resampled.length; i += 1) {
      expect(computeDistance(resampled[i - 1]!, resampled[i]!)).toBeLessThanOrEqual(100.5);
    }

    expect(computePathLength(resampled)).toBeCloseTo(computePathLength(path), 3);
  });

  it('리샘플링은 원래 꼭짓점을 유지한다', () => {
    const corner = { lng: 127, lat: 37.001 };
    const resampled = resamplePath([ORIGIN, corner, { lng: 127.001, lat: 37.001 }], 30);

    expect(resampled).toContainEqual(corner);
  });

  it('경로 위 거리로 위치·방위·구간을 찾는다', () => {
    const path = [ORIGIN, NORTH, { lng: 128, lat: 38 }];
    const first = computeDistance(ORIGIN, NORTH);
    const located = locateAlongPath(path, first / 2);

    expect(located.point.lat).toBeCloseTo(37.5, 6);
    expect(located.bearing).toBeCloseTo(0, 5);
    expect(located.segmentIndex).toBe(0);

    const second = locateAlongPath(path, first + 1000);

    expect(second.segmentIndex).toBe(1);
    expect(second.point.lat).toBeCloseTo(38, 2);
  });

  it('범위를 벗어난 거리는 양 끝으로 클램프한다', () => {
    const path = [ORIGIN, NORTH];

    expect(locateAlongPath(path, -50).point).toEqual(ORIGIN);
    expect(locateAlongPath(path, 9e9).point).toEqual(NORTH);
  });

  it('점과 선분 사이의 최단 거리를 계산한다', () => {
    const west = { lng: 127.0, lat: 37.5 };
    const east = { lng: 127.01, lat: 37.5 };
    const above = { lng: 127.005, lat: 37.501 };

    // 선분 한가운데 위쪽: 위도 0.001° ≈ 111.2 m (꼭짓점까지보다 훨씬 가깝다)
    expect(computeDistanceToSegment(above, west, east)).toBeCloseTo(111.2, 0);
    expect(computeDistanceToSegment(above, west, east)).toBeLessThan(computeDistance(above, west));

    // 선분 바깥쪽은 가까운 끝점까지의 거리
    const beyond = { lng: 127.02, lat: 37.5 };

    expect(computeDistanceToSegment(beyond, west, east)).toBeCloseTo(computeDistance(beyond, east), 0);

    // 길이가 0인 선분은 점 사이 거리
    expect(computeDistanceToSegment(above, west, west)).toBeCloseTo(computeDistance(above, west), 0);
  });

  it('점을 선분에 투영하면 비율 t(0–1로 제한)와 수선의 발을 돌려준다', () => {
    const west = { lng: 127.0, lat: 37.5 };
    const east = { lng: 127.01, lat: 37.5 };

    const middle = projectOntoSegment({ lng: 127.005, lat: 37.501 }, west, east);

    expect(middle.t).toBeCloseTo(0.5, 6);
    expect(middle.foot.lng).toBeCloseTo(127.005, 9);
    expect(middle.foot.lat).toBeCloseTo(37.5, 9);

    // 선분 밖은 가까운 끝으로 제한한다
    expect(projectOntoSegment({ lng: 127.02, lat: 37.5 }, west, east)).toEqual({ t: 1, foot: east });
    expect(projectOntoSegment({ lng: 126.99, lat: 37.5 }, west, east)).toEqual({ t: 0, foot: west });

    // 길이 0 선분은 t = 0, 발 = 시작점
    expect(projectOntoSegment({ lng: 127.005, lat: 37.501 }, west, west)).toEqual({ t: 0, foot: west });
  });

  it('점과 경로 사이의 최단 거리는 가장 가까운 선분 기준이다', () => {
    const path = [
      { lng: 127.0, lat: 37.5 },
      { lng: 127.01, lat: 37.5 },
      { lng: 127.01, lat: 37.51 },
    ];

    expect(computeDistanceToPath({ lng: 127.005, lat: 37.501 }, path)).toBeCloseTo(111.2, 0);
    expect(computeDistanceToPath({ lng: 127.0, lat: 37.5 }, [{ lng: 127.0, lat: 37.5 }])).toBe(0);
    expect(computeDistanceToPath({ lng: 127.0, lat: 37.5 }, [])).toBe(Number.POSITIVE_INFINITY);
  });
});
