import { describe, expect, it } from 'vitest';
import { DEG_TO_RAD, EARTH_RADIUS_METERS, computeDistance } from '@shared/domain/geo/GeoMath';
import type { Mountain } from '@shared/model/Mountain';
import { PARENT_MOUNTAIN_MAX_METERS, findParentMountain } from '@renderer/service/ParentMountain';

/** 위도 1도 ≈ 111.2 km — 0.01도 ≈ 1.1 km */
const createMountain = (id: string, lat: number, lng: number): Mountain => ({
  id,
  name: id,
  elevation: 800,
  region: '서울',
  summit: { lat, lng },
});

/** 정북으로 meters만큼 떨어진 위도 차 (도) */
const offsetLatDegrees = (meters: number): number => meters / (EARTH_RADIUS_METERS * DEG_TO_RAD);

const BUKHAN = createMountain('bukhansan', 37.66, 126.98);
const DOBONG = createMountain('dobongsan', 37.7, 127.01);
const KFS_A = createMountain('kfs-111100101', 37.5, 127.5);

describe('findParentMountain', () => {
  it('최대 거리 상수는 5,000 m다', () => {
    expect(PARENT_MOUNTAIN_MAX_METERS).toBe(5000);
  });

  it('산림청 등산로 id의 산 코드가 목록에 있으면 거리와 무관하게 그 산이다', () => {
    const target = { id: 'kfs/111100101/3/0', points: [{ lat: 37.66, lng: 126.98 }] };

    expect(findParentMountain(target, [BUKHAN, KFS_A], null)).toBe(KFS_A);
  });

  it('산 코드가 목록에 없으면 거리로 찾는다', () => {
    const target = { id: 'kfs/999999999/1/0', points: [{ lat: 37.661, lng: 126.981 }] };

    expect(findParentMountain(target, [KFS_A, BUKHAN], null)).toBe(BUKHAN);
  });

  it('고른 산의 정상이 5 km 이내면 더 가까운 산보다 고른 산을 우선한다', () => {
    // 도봉산 정상에서 약 0.7 km, 북한산 정상에서 약 4.5 km
    const target = { points: [{ lat: 37.695, lng: 127.005 }] };

    expect(findParentMountain(target, [BUKHAN, DOBONG], null)).toBe(DOBONG);
    expect(findParentMountain(target, [BUKHAN, DOBONG], BUKHAN)).toBe(BUKHAN);
  });

  it('고른 산이 5 km 밖이면 가장 가까운 산이다', () => {
    const target = { points: [{ lat: 37.661, lng: 126.981 }] };

    expect(findParentMountain(target, [BUKHAN, KFS_A], KFS_A)).toBe(BUKHAN);
  });

  it('모든 산이 5 km 밖이면 null이다', () => {
    // 북한산 정상에서 북쪽으로 약 5.6 km
    const target = { points: [{ lat: 37.71, lng: 126.98 }] };

    expect(findParentMountain(target, [BUKHAN], null)).toBeNull();
    expect(findParentMountain(target, [BUKHAN], BUKHAN)).toBeNull();
  });

  it('긴 등산로는 좌표 중 가장 가까운 점 기준으로 잰다', () => {
    // 첫 점은 북한산에서 약 11 km, 마지막 점은 정상 근처
    const target = {
      points: [
        { lat: 37.56, lng: 126.98 },
        { lat: 37.61, lng: 126.98 },
        { lat: 37.659, lng: 126.98 },
      ],
    };

    expect(findParentMountain(target, [BUKHAN], null)).toBe(BUKHAN);
  });

  it('같은 거리면 목록 순서가 앞선 산이다', () => {
    const first = createMountain('first', 37.6, 127.0);
    const second = createMountain('second', 37.6, 127.0);
    const target = { points: [{ lat: 37.601, lng: 127.0 }] };

    expect(findParentMountain(target, [first, second], null)).toBe(first);
    expect(findParentMountain(target, [second, first], null)).toBe(second);
  });

  it('OSM id(way/123)는 거리로 찾는다', () => {
    const target = { id: 'way/123', points: [{ lat: 37.661, lng: 126.981 }] };

    expect(findParentMountain(target, [KFS_A, BUKHAN], null)).toBe(BUKHAN);
  });

  it('정북 약 4,998 m의 정상은 경계 상자 사전 거르기에서 빠지지 않는다', () => {
    const target = { points: [{ lat: 37.6, lng: 127.0 }] };
    const north = createMountain('north', 37.6 + offsetLatDegrees(4998), 127.0);

    expect(computeDistance(target.points[0]!, north.summit)).toBeCloseTo(4998, 3);
    expect(findParentMountain(target, [north], null)).toBe(north);
  });

  it('5,000 m 경계(부동소수 한도까지 가까운 거리)의 정상은 포함한다', () => {
    const target = { points: [{ lat: 37.6, lng: 127.0 }] };
    const edge = createMountain('edge', 37.6 + offsetLatDegrees(PARENT_MOUNTAIN_MAX_METERS - 0.0001), 127.0);
    const distance = computeDistance(target.points[0]!, edge.summit);

    expect(distance).toBeGreaterThan(PARENT_MOUNTAIN_MAX_METERS - 0.001);
    expect(distance).toBeLessThanOrEqual(PARENT_MOUNTAIN_MAX_METERS);
    expect(findParentMountain(target, [edge], null)).toBe(edge);
  });

  it('산 목록에 없는 고른 산(임시 산)은 2순위로 쓰지 않는다', () => {
    const temporary = createMountain('gpx-temp', 37.661, 126.981);
    const target = { points: [{ lat: 37.661, lng: 126.981 }] };

    expect(findParentMountain(target, [BUKHAN], temporary)).toBe(BUKHAN);
    expect(findParentMountain(target, [KFS_A], temporary)).toBeNull();
  });

  it('좌표가 없으면 null이다', () => {
    expect(findParentMountain({ points: [] }, [BUKHAN], BUKHAN)).toBeNull();
  });

  it('최대 거리를 넘기면 그 거리 안에서 찾는다 (F26 — 경로 작성 산 자동 선택)', () => {
    // 북한산 정상에서 북쪽으로 약 5.6 km
    const target = { points: [{ lat: 37.71, lng: 126.98 }] };

    expect(findParentMountain(target, [BUKHAN], null, 10_000)).toBe(BUKHAN);
    expect(findParentMountain(target, [BUKHAN], null, 5_500)).toBeNull();
  });
});
