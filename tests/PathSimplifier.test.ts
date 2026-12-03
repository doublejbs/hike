import { describe, expect, it } from 'vitest';
import { computeDistanceToPath } from '@shared/domain/geo/GeoMath';
import { simplifyPath, simplifyPathToLimit } from '@shared/domain/geo/PathSimplifier';
import type { GeoPoint } from '@shared/model/GeoPoint';

const METERS_PER_DEGREE = 111_195;
const ORIGIN = { lng: 127.0, lat: 37.5 };
/** 투영(등장방형)과 하버사인 거리 차이를 덮는 여유 (m) */
const DISTANCE_SLACK = 0.05;

/** 원점 기준 동·북 방향 m 좌표 → 경위도 */
const toPoint = (east: number, north: number): GeoPoint => ({
  lng: ORIGIN.lng + east / (METERS_PER_DEGREE * Math.cos((ORIGIN.lat * Math.PI) / 180)),
  lat: ORIGIN.lat + north / METERS_PER_DEGREE,
});

/** 20 m 간격으로 굽이치는 경로 */
const buildWindingPath = (count: number): GeoPoint[] => {
  const points: GeoPoint[] = [];
  let east = 0;
  let north = 0;
  let heading = 0;

  for (let k = 0; k < count; k += 1) {
    points.push(toPoint(east, north));
    heading += Math.sin(k / 7) * 0.4;
    east += 20 * Math.sin(heading);
    north += 20 * Math.cos(heading);
  }

  return points;
};

describe('PathSimplifier', () => {
  it('세 점 미만이면 그대로(복사본) 돌려준다', () => {
    const path = [toPoint(0, 0), toPoint(10, 0)];
    const result = simplifyPath(path, 5);

    expect(result).toEqual(path);
    expect(result).not.toBe(path);
    expect(simplifyPath([], 5)).toEqual([]);
  });

  it('일직선 위의 점은 양 끝만 남긴다', () => {
    const path = Array.from({ length: 50 }, (_, index) => toPoint(index * 20, index * 5));

    expect(simplifyPath(path, 1)).toEqual([path[0], path[49]]);
  });

  it('허용 오차보다 크게 꺾인 모서리는 남긴다', () => {
    const path = [toPoint(0, 0), toPoint(100, 0), toPoint(200, 0), toPoint(200, 100), toPoint(200, 200)];
    const result = simplifyPath(path, 5);

    expect(result).toEqual([path[0], path[2], path[4]]);
  });

  it('원 경로의 모든 점은 단순화된 경로에서 허용 오차 이내이고 양 끝은 그대로다', () => {
    const path = buildWindingPath(1500);

    for (const tolerance of [1, 15]) {
      const result = simplifyPath(path, tolerance);

      expect(result.length).toBeLessThan(path.length);
      expect(result[0]).toEqual(path[0]);
      expect(result.at(-1)).toEqual(path.at(-1));

      for (const point of path) {
        expect(computeDistanceToPath(point, result)).toBeLessThanOrEqual(tolerance + DISTANCE_SLACK);
      }
    }
  });

  it('입력 배열을 바꾸지 않고 같은 입력이면 같은 결과다', () => {
    const path = buildWindingPath(300);
    const copy = path.map((point) => ({ ...point }));

    expect(simplifyPath(path, 3)).toEqual(simplifyPath(path, 3));
    expect(path).toEqual(copy);
  });

  it('점 수 상한을 넘으면 허용 오차를 키워 상한 이하로 줄인다', () => {
    const path = buildWindingPath(2000);
    const result = simplifyPathToLimit(path, 1, 60);

    expect(result.length).toBeLessThanOrEqual(60);
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result[0]).toEqual(path[0]);
    expect(result.at(-1)).toEqual(path.at(-1));
  });

  it('상한 안이면 주어진 허용 오차 결과와 같다', () => {
    const path = buildWindingPath(400);

    expect(simplifyPathToLimit(path, 15, 10_000)).toEqual(simplifyPath(path, 15));
  });
});
