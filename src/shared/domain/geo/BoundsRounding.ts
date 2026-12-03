import type { BoundingBox } from '../../model/BoundingBox';

const BOUNDS_ROUNDING_FACTOR = 1000;

const roundBoundsCoordinate = (value: number): number =>
  Math.round(value * BOUNDS_ROUNDING_FACTOR) / BOUNDS_ROUNDING_FACTOR;

/** 캐시 키·동시 요청 합치기용으로 좌표를 소수 셋째 자리(약 100 m)로 반올림한다 (Overpass·등산로 타일 조회 공용) */
export const roundBounds = (bounds: BoundingBox): BoundingBox => ({
  south: roundBoundsCoordinate(bounds.south),
  west: roundBoundsCoordinate(bounds.west),
  north: roundBoundsCoordinate(bounds.north),
  east: roundBoundsCoordinate(bounds.east),
});
