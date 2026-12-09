import type { GeoPoint } from '@shared/model/GeoPoint';

/** 타일 좌표 (웹 메르카토르 XYZ) */
export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

/** 오프라인 팩 타일 범위 계산 결과 (docs/MobileSpec.md 17.2) */
export interface OfflinePackTilePlan {
  /** 기본 지도 벡터 타일 (줌 오름차순, 같은 줌은 x·y 순) */
  baseTiles: TileCoord[];
  /** 음영기복·지형 DEM 타일 */
  demTiles: TileCoord[];
  minZoom: number;
  /** 기본 지도 최대 줌 (상한에 맞추느라 낮췄을 수 있다). 타일이 없으면 minZoom */
  baseMaxZoom: number;
  /** DEM 최대 줌 */
  demMaxZoom: number;
  /** 벡터 + DEM 합 */
  tileCount: number;
  /** 최소 줌까지 낮춰도 상한을 넘으면 true (경로가 너무 길다 — 받지 않는다) */
  isOverLimit: boolean;
}

export interface OfflinePackTileOptions {
  /** 경로 양쪽 버퍼 (m) */
  bufferMeters: number;
  minZoom: number;
  /** 기본 지도 최대 줌 (OpenFreeMap 최대 14) */
  baseMaxZoom: number;
  /** DEM 최대 줌 */
  demMaxZoom: number;
  /** 팩 하나의 벡터 + DEM 타일 수 상한 */
  maxTiles: number;
}

/** 경로 양쪽 2 km */
export const OFFLINE_PACK_BUFFER_METERS = 2_000;
export const OFFLINE_PACK_MIN_ZOOM = 10;
/** OpenFreeMap 벡터 타일 최대 줌 — 그 이상은 MapLibre가 과확대한다 */
export const OFFLINE_PACK_BASE_MAX_ZOOM = 14;
/** 음영기복용 DEM은 저줌만 */
export const OFFLINE_PACK_DEM_MAX_ZOOM = 12;
/** 팩 하나의 벡터 + DEM 타일 상한 */
export const OFFLINE_PACK_MAX_TILES = 2_000;

export const DEFAULT_OFFLINE_PACK_TILE_OPTIONS: OfflinePackTileOptions = {
  bufferMeters: OFFLINE_PACK_BUFFER_METERS,
  minZoom: OFFLINE_PACK_MIN_ZOOM,
  baseMaxZoom: OFFLINE_PACK_BASE_MAX_ZOOM,
  demMaxZoom: OFFLINE_PACK_DEM_MAX_ZOOM,
  maxTiles: OFFLINE_PACK_MAX_TILES,
};

/** 웹 메르카토르가 그릴 수 있는 위도 한계 */
const MAX_MERCATOR_LAT = 85.05112878;
const METERS_PER_DEGREE_LAT = 111_320;
/** 위도 cos가 이보다 작으면(극 근처) 경도 폭 계산을 이 값으로 막는다 */
const MIN_COS_LAT = 0.01;
const EARTH_RADIUS_M = 6_371_000;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 경도·위도가 지도에 쓸 수 있는 값인지 */
const isValidPoint = (point: GeoPoint): boolean =>
  Number.isFinite(point.lng) &&
  Number.isFinite(point.lat) &&
  point.lng >= -180 &&
  point.lng <= 180 &&
  point.lat >= -90 &&
  point.lat <= 90;

/** 경도·위도 → 줌 z의 타일 x·y (웹 메르카토르, 범위 밖은 가장자리 타일로) */
export const lngLatToTile = (lng: number, lat: number, z: number): { x: number; y: number } => {
  const count = 2 ** z;
  const clampedLat = clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT);
  const latRad = (clampedLat * Math.PI) / 180;
  const xRatio = (lng + 180) / 360;
  const yRatio = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2;

  return {
    x: clamp(Math.floor(xRatio * count), 0, count - 1),
    y: clamp(Math.floor(yRatio * count), 0, count - 1),
  };
};

/** 두 점 사이 대권 거리 (m) */
const distanceMeters = (a: GeoPoint, b: GeoPoint): number => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * 점 사이가 step(m)보다 멀면 사이에 점을 넣는다 — 점이 듬성한 경로에서 버퍼 상자 사이에 빈틈이 생기지 않게.
 * 잘못된 좌표(NaN·범위 밖)는 뺀다
 */
export const densifyPath = (path: readonly GeoPoint[], stepMeters: number): GeoPoint[] => {
  const valid = path.filter(isValidPoint);
  const result: GeoPoint[] = [];

  valid.forEach((point, index) => {
    const previous = index > 0 ? valid[index - 1] : undefined;

    if (previous !== undefined && stepMeters > 0) {
      const distance = distanceMeters(previous, point);
      const steps = Math.ceil(distance / stepMeters);

      for (let step = 1; step < steps; step += 1) {
        const ratio = step / steps;

        result.push({
          lng: previous.lng + (point.lng - previous.lng) * ratio,
          lat: previous.lat + (point.lat - previous.lat) * ratio,
        });
      }
    }

    result.push({ lng: point.lng, lat: point.lat });
  });

  return result;
};

/** 점 주변 ±buffer(m) 경계 상자 (경도는 날짜 변경선을 넘지 않게 자른다) */
const bufferBox = (point: GeoPoint, bufferMeters: number) => {
  const dLat = bufferMeters / METERS_PER_DEGREE_LAT;
  const cosLat = Math.max(MIN_COS_LAT, Math.cos((point.lat * Math.PI) / 180));
  const dLng = bufferMeters / (METERS_PER_DEGREE_LAT * cosLat);

  return {
    west: clamp(point.lng - dLng, -180, 180),
    east: clamp(point.lng + dLng, -180, 180),
    south: clamp(point.lat - dLat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT),
    north: clamp(point.lat + dLat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT),
  };
};

/** 타일 키 "z/x/y" */
export const toTileKey = ({ z, x, y }: TileCoord): string => `${z}/${x}/${y}`;

/** 한 줌에서 점들의 버퍼 상자가 덮는 타일 (합집합, 중복 없음, x·y 순) */
export const collectZoomTiles = (
  points: readonly GeoPoint[],
  z: number,
  bufferMeters: number,
): TileCoord[] => {
  const seen = new Set<string>();
  const tiles: TileCoord[] = [];

  points.forEach((point) => {
    const box = bufferBox(point, bufferMeters);
    const topLeft = lngLatToTile(box.west, box.north, z);
    const bottomRight = lngLatToTile(box.east, box.south, z);

    for (let x = topLeft.x; x <= bottomRight.x; x += 1) {
      for (let y = topLeft.y; y <= bottomRight.y; y += 1) {
        const tile = { z, x, y };
        const key = toTileKey(tile);

        if (!seen.has(key)) {
          seen.add(key);
          tiles.push(tile);
        }
      }
    }
  });

  return tiles.sort((a, b) => a.x - b.x || a.y - b.y);
};

const collectRange = (
  points: readonly GeoPoint[],
  minZoom: number,
  maxZoom: number,
  bufferMeters: number,
  cache: Map<number, TileCoord[]>,
): TileCoord[] => {
  const tiles: TileCoord[] = [];

  for (let z = minZoom; z <= maxZoom; z += 1) {
    let zoomTiles = cache.get(z);

    if (zoomTiles === undefined) {
      zoomTiles = collectZoomTiles(points, z, bufferMeters);
      cache.set(z, zoomTiles);
    }

    tiles.push(...zoomTiles);
  }

  return tiles;
};

/**
 * 경로 주변 오프라인 팩 타일 범위 (docs/MobileSpec.md 17.2).
 * 경로 점마다(듬성하면 사이에 점을 넣어) ±버퍼 경계 상자를 줌별 타일로 바꿔 합집합을 낸다.
 * 벡터는 minZoom–baseMaxZoom, DEM은 minZoom–min(demMaxZoom, 벡터 최대 줌).
 * 합이 maxTiles를 넘으면 최대 줌을 하나씩 낮춘다(14 → 13 → 12 …, minZoom까지). minZoom에서도 넘으면 isOverLimit.
 * 쓸 수 있는 점이 없으면 빈 결과
 */
export const planOfflinePackTiles = (
  path: readonly GeoPoint[],
  options: OfflinePackTileOptions = DEFAULT_OFFLINE_PACK_TILE_OPTIONS,
): OfflinePackTilePlan => {
  const { bufferMeters, minZoom, maxTiles } = options;
  const points = densifyPath(path, bufferMeters / 2);

  if (points.length === 0) {
    return {
      baseTiles: [],
      demTiles: [],
      minZoom,
      baseMaxZoom: minZoom,
      demMaxZoom: minZoom,
      tileCount: 0,
      isOverLimit: false,
    };
  }

  const cache = new Map<number, TileCoord[]>();
  let baseMaxZoom = Math.max(minZoom, options.baseMaxZoom);

  for (;;) {
    const demMaxZoom = Math.max(minZoom, Math.min(options.demMaxZoom, baseMaxZoom));
    const baseTiles = collectRange(points, minZoom, baseMaxZoom, bufferMeters, cache);
    const demTiles = collectRange(points, minZoom, demMaxZoom, bufferMeters, cache);
    const tileCount = baseTiles.length + demTiles.length;

    if (tileCount <= maxTiles || baseMaxZoom <= minZoom) {
      return {
        baseTiles,
        demTiles,
        minZoom,
        baseMaxZoom,
        demMaxZoom,
        tileCount,
        isOverLimit: tileCount > maxTiles,
      };
    }

    baseMaxZoom -= 1;
  }
};
