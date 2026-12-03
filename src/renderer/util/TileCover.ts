import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { toTileCoordinate } from '@shared/domain/elevation/TerrariumCodec';
import { EARTH_RADIUS_METERS } from '@shared/domain/geo/GeoMath';

const DEG_TO_RAD = Math.PI / 180;
const METERS_PER_DEGREE_LAT = (EARTH_RADIUS_METERS * Math.PI) / 180;
/** 극지방에서 경도 폭이 무한대로 커지지 않게 하는 cos 하한 */
const MIN_COS_LATITUDE = 0.01;

export interface TileKey {
  x: number;
  y: number;
  z: number;
}

export const toTileKeyString = (key: TileKey): string => `${key.z}/${key.x}/${key.y}`;

/** 지점들을 감싸는 경계 상자. 지점이 없으면 null */
export const computePathBounds = (points: GeoPoint[]): BoundingBox | null => {
  if (points.length === 0) {
    return null;
  }

  return points.reduce<BoundingBox>(
    (bounds, point) => ({
      south: Math.min(bounds.south, point.lat),
      west: Math.min(bounds.west, point.lng),
      north: Math.max(bounds.north, point.lat),
      east: Math.max(bounds.east, point.lng),
    }),
    { south: Infinity, west: Infinity, north: -Infinity, east: -Infinity },
  );
};

/** 경계 상자를 사방으로 meters만큼 넓힌다 (경도 폭은 가장 높은 위도 기준) */
export const expandBounds = (bounds: BoundingBox, meters: number): BoundingBox => {
  const latDelta = meters / METERS_PER_DEGREE_LAT;
  const widestLatitude = Math.max(Math.abs(bounds.south), Math.abs(bounds.north));
  const cosLatitude = Math.max(MIN_COS_LATITUDE, Math.cos(widestLatitude * DEG_TO_RAD));
  const lngDelta = latDelta / cosLatitude;

  return {
    south: bounds.south - latDelta,
    west: bounds.west - lngDelta,
    north: bounds.north + latDelta,
    east: bounds.east + lngDelta,
  };
};

/** 지점들이 걸친 256px 타일 목록 (중복 제거, 처음 등장한 순서) */
export const collectTileKeys = (points: GeoPoint[], zoom: number): TileKey[] => {
  const keys = new Map<string, TileKey>();

  points.forEach((point) => {
    const { x, y, z } = toTileCoordinate(point, zoom);
    const key = { x, y, z };
    const id = toTileKeyString(key);

    if (!keys.has(id)) {
      keys.set(id, key);
    }
  });

  return [...keys.values()];
};

/** zooms(내림차순) 중 필요한 타일 수가 maxTiles 이하인 가장 큰 줌. 모두 넘으면 마지막(가장 작은) 줌 */
export const chooseSamplingZoom = (points: GeoPoint[], zooms: number[], maxTiles: number): number => {
  const fitting = zooms.find((zoom) => collectTileKeys(points, zoom).length <= maxTiles);

  return fitting ?? zooms.at(-1) ?? 0;
};
