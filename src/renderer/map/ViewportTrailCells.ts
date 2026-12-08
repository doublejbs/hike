import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Poi } from '@shared/model/Poi';
import type { Trail } from '@shared/model/Trail';
import type { TrailTileContent } from '@shared/domain/trailtile/TrailTileFormat';
import {
  TRAIL_TILE_CELL_DEGREES,
  formatTrailTileCellKey,
  toTrailTileCellIndex,
  toTrailTileCellKey,
} from '@shared/domain/trailtile/TrailTileFormat';
import { TRAIL_TILE_COVERAGE } from '@shared/domain/trailtile/TrailTileManifest';
import { MAX_BOUNDS_SPAN_DEGREES } from '@shared/validation/InputValidator';

/** 이 줌 이상에서만 화면 영역 등산로를 불러온다 (F24) */
export const VIEWPORT_TRAIL_MIN_ZOOM = 11;

/** 누적해 둘 화면 영역 칸 수 한도 (그래프 재구성 비용 때문에 화면 최대 25칸의 2배 남짓) */
export const VIEWPORT_TRAIL_MAX_CELLS = 60;

/** 요청 상자 한 변의 칸 수 한도 (입력 검증 한도 0.5° = 5칸) */
export const VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE = Math.round(MAX_BOUNDS_SPAN_DEGREES / TRAIL_TILE_CELL_DEGREES);

/**
 * 요청 상자의 북·동 끝을 칸 경계보다 아주 조금 안쪽으로 둔다 — 부동소수 오차로 한 변이 0.5°를 넘지 않게,
 * 그리고 경계에 걸친 다음 칸을 세지 않게. 서비스의 좌표 반올림(소수 셋째 자리)이 원래 경계로 되돌린다
 */
const EDGE_EPSILON_DEGREES = 1e-9;

const CELL_FACTOR = 1 / TRAIL_TILE_CELL_DEGREES;

/** 0.1° 격자 칸 번호 범위 (양 끝 포함) */
export interface ViewportCellWindow {
  westIndex: number;
  eastIndex: number;
  southIndex: number;
  northIndex: number;
}

const isInsideBounds = (bounds: BoundingBox, point: GeoPoint): boolean =>
  point.lng >= bounds.west && point.lng <= bounds.east && point.lat >= bounds.south && point.lat <= bounds.north;

/** 국내 등산로 타일 범위 안인지 (화면 영역 조회는 이 범위만 — 국외는 공용 Overpass 부담 때문에 산 선택 때만) */
export const isInsideTrailTileCoverage = (point: GeoPoint): boolean => isInsideBounds(TRAIL_TILE_COVERAGE, point);

/** 한 축의 칸 범위: 경계를 격자에 맞춰 바깥쪽으로 넓히고, 한도를 넘으면 중심 칸 기준으로 자른다 */
const toAxisRange = (min: number, max: number, center: number): [number, number] => {
  const low = toTrailTileCellIndex(min);
  // 끝이 정확히 칸 경계면 그 다음 칸은 넣지 않는다
  const high = Math.max(low, Math.ceil(max * CELL_FACTOR) - 1);

  if (high - low + 1 <= VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE) {
    return [low, high];
  }

  const start = toTrailTileCellIndex(center) - Math.floor((VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE - 1) / 2);

  return [start, start + VIEWPORT_TRAIL_MAX_CELLS_PER_SIDE - 1];
};

/**
 * 화면 경계 → 불러올 칸 범위. 줌이 낮거나, 경계가 잘못됐거나, 화면 중심이 국내 타일 범위 밖이면 null.
 * 한 변이 5칸(0.5°)을 넘으면 화면 중심 칸 기준 5칸으로 자른다
 */
export const computeViewportCellWindow = (bounds: BoundingBox, zoom: number): ViewportCellWindow | null => {
  const values = [bounds.south, bounds.west, bounds.north, bounds.east, zoom];

  if (!values.every(Number.isFinite) || zoom < VIEWPORT_TRAIL_MIN_ZOOM) {
    return null;
  }

  if (bounds.south >= bounds.north || bounds.west >= bounds.east) {
    return null;
  }

  const center = { lng: (bounds.west + bounds.east) / 2, lat: (bounds.south + bounds.north) / 2 };

  if (!isInsideTrailTileCoverage(center)) {
    return null;
  }

  const [westIndex, eastIndex] = toAxisRange(bounds.west, bounds.east, center.lng);
  const [southIndex, northIndex] = toAxisRange(bounds.south, bounds.north, center.lat);

  return { westIndex, eastIndex, southIndex, northIndex };
};

const parseCellKey = (key: string): [number, number] | null => {
  const [lngText, latText] = key.split('_');
  const lngIndex = Number(lngText);
  const latIndex = Number(latText);

  return Number.isInteger(lngIndex) && Number.isInteger(latIndex) ? [lngIndex, latIndex] : null;
};

/**
 * 실제 화면이 걸치는 칸 범위 (격자에 맞춰 바깥쪽으로 넓힘). 조회 범위와 달리 줌·국내 범위를 보지 않고 5칸으로 자르지도 않는다 —
 * 산 선택 때 남길 칸·퇴출 보호 칸을 지금 화면 그대로 판단하는 데 쓴다. 경계가 잘못됐으면 null
 */
export const computeScreenCellWindow = (bounds: BoundingBox): ViewportCellWindow | null => {
  const values = [bounds.south, bounds.west, bounds.north, bounds.east];

  if (!values.every(Number.isFinite) || bounds.south >= bounds.north || bounds.west >= bounds.east) {
    return null;
  }

  const westIndex = toTrailTileCellIndex(bounds.west);
  const southIndex = toTrailTileCellIndex(bounds.south);

  return {
    westIndex,
    eastIndex: Math.max(westIndex, Math.ceil(bounds.east * CELL_FACTOR) - 1),
    southIndex,
    northIndex: Math.max(southIndex, Math.ceil(bounds.north * CELL_FACTOR) - 1),
  };
};

/** 칸 키가 칸 범위 안인지 (형식이 틀린 키는 false) */
export const isCellKeyInWindow = (key: string, cellWindow: ViewportCellWindow): boolean => {
  const parsed = parseCellKey(key);

  if (!parsed) {
    return false;
  }

  const [lngIndex, latIndex] = parsed;

  return (
    lngIndex >= cellWindow.westIndex &&
    lngIndex <= cellWindow.eastIndex &&
    latIndex >= cellWindow.southIndex &&
    latIndex <= cellWindow.northIndex
  );
};

/** 칸 범위의 칸 키 (`TrailTileFormat`과 같은 키). 남→북, 같은 줄에서는 서→동 순 */
export const listViewportCellKeys = (cellWindow: ViewportCellWindow): string[] => {
  const keys: string[] = [];

  for (let latIndex = cellWindow.southIndex; latIndex <= cellWindow.northIndex; latIndex += 1) {
    for (let lngIndex = cellWindow.westIndex; lngIndex <= cellWindow.eastIndex; lngIndex += 1) {
      keys.push(formatTrailTileCellKey(lngIndex, latIndex));
    }
  }

  return keys;
};

/** 칸 범위의 요청 상자 (입력 검증 한도 0.5°를 넘지 않는다) */
export const toViewportRequestBounds = (cellWindow: ViewportCellWindow): BoundingBox => ({
  south: cellWindow.southIndex / CELL_FACTOR,
  west: cellWindow.westIndex / CELL_FACTOR,
  north: (cellWindow.northIndex + 1) / CELL_FACTOR - EDGE_EPSILON_DEGREES,
  east: (cellWindow.eastIndex + 1) / CELL_FACTOR - EDGE_EPSILON_DEGREES,
});

/**
 * 칸 범위의 요청 상자 중심이 국내 타일 범위 안인지. TrailTileService가 요청 상자 중심으로 타일·Overpass를 고르므로
 * 화면 중심이 범위 안이어도 이 값이 false면 공용 Overpass로 가게 되어 요청하지 않는다
 */
export const isRequestInsideTrailTileCoverage = (cellWindow: ViewportCellWindow): boolean => {
  const bounds = toViewportRequestBounds(cellWindow);

  return isInsideTrailTileCoverage({ lng: (bounds.west + bounds.east) / 2, lat: (bounds.south + bounds.north) / 2 });
};

/** 칸 범위 중 아직 받지 않은 칸을 덮는 가장 작은 칸 범위. 모두 받았으면 null (요청하지 않는다) */
export const findMissingCellWindow = (
  cellWindow: ViewportCellWindow,
  isCovered: (key: string) => boolean,
): ViewportCellWindow | null => {
  let missing: ViewportCellWindow | null = null;

  for (let latIndex = cellWindow.southIndex; latIndex <= cellWindow.northIndex; latIndex += 1) {
    for (let lngIndex = cellWindow.westIndex; lngIndex <= cellWindow.eastIndex; lngIndex += 1) {
      if (isCovered(formatTrailTileCellKey(lngIndex, latIndex))) {
        continue;
      }

      missing = missing
        ? {
            westIndex: Math.min(missing.westIndex, lngIndex),
            eastIndex: Math.max(missing.eastIndex, lngIndex),
            southIndex: Math.min(missing.southIndex, latIndex),
            northIndex: Math.max(missing.northIndex, latIndex),
          }
        : { westIndex: lngIndex, eastIndex: lngIndex, southIndex: latIndex, northIndex: latIndex };
    }
  }

  return missing;
};

/**
 * 한도를 넘은 만큼 버릴 칸: 보호 칸(현재 화면·선택한 산 영역·경로가 지나는 칸)을 빼고
 * 마지막으로 화면에 들어온 시각이 오래된 순. 보호 칸만 남으면 한도를 넘어도 더 버리지 않는다
 */
export const selectCellsToEvict = (
  lastSeenByCell: ReadonlyMap<string, number>,
  protectedKeys: ReadonlySet<string>,
  maxCells: number,
): string[] => {
  const overflow = lastSeenByCell.size - maxCells;

  if (overflow <= 0) {
    return [];
  }

  return [...lastSeenByCell.entries()]
    .filter(([key]) => !protectedKeys.has(key))
    .sort((a, b) => a[1] - b[1])
    .slice(0, overflow)
    .map(([key]) => key);
};

/** 좌표들이 지나는 칸 키 */
export const listPointCellKeys = (points: readonly GeoPoint[]): Set<string> =>
  new Set(points.map((point) => toTrailTileCellKey(point.lng, point.lat)));

/** 등산로·POI 묶음을 합친다: id로 중복 제거(먼저 들어온 것 유지), 들어온 순서 유지 */
export const mergeTrailContents = (parts: readonly TrailTileContent[]): TrailTileContent => {
  const trailIds = new Set<string>();
  const poiIds = new Set<string>();
  const trails: Trail[] = [];
  const pois: Poi[] = [];

  for (const part of parts) {
    for (const trail of part.trails) {
      if (!trailIds.has(trail.id)) {
        trailIds.add(trail.id);
        trails.push(trail);
      }
    }

    for (const poi of part.pois) {
      if (!poiIds.has(poi.id)) {
        poiIds.add(poi.id);
        pois.push(poi);
      }
    }
  }

  return { trails, pois };
};

/** 등산로 경계 상자가 칸 집합의 칸 하나라도 걸치는지 */
const touchesCells = (trail: Trail, cells: ReadonlySet<string>): boolean => {
  if (trail.points.length === 0) {
    return false;
  }

  let westIndex = Infinity;
  let eastIndex = -Infinity;
  let southIndex = Infinity;
  let northIndex = -Infinity;

  for (const point of trail.points) {
    const lngIndex = toTrailTileCellIndex(point.lng);
    const latIndex = toTrailTileCellIndex(point.lat);

    westIndex = Math.min(westIndex, lngIndex);
    eastIndex = Math.max(eastIndex, lngIndex);
    southIndex = Math.min(southIndex, latIndex);
    northIndex = Math.max(northIndex, latIndex);
  }

  for (let latIndex = southIndex; latIndex <= northIndex; latIndex += 1) {
    for (let lngIndex = westIndex; lngIndex <= eastIndex; lngIndex += 1) {
      if (cells.has(formatTrailTileCellKey(lngIndex, latIndex))) {
        return true;
      }
    }
  }

  return false;
};

/** 남은 칸에 걸치는 등산로(경계 상자 기준)와 남은 칸 안의 POI만 남긴다 (칸을 버린 뒤) */
export const filterContentByCells = (content: TrailTileContent, cells: ReadonlySet<string>): TrailTileContent => ({
  trails: content.trails.filter((trail) => touchesCells(trail, cells)),
  pois: content.pois.filter((poi) => cells.has(toTrailTileCellKey(poi.point.lng, poi.point.lat))),
});

/** 칸들과 (있으면) 기준 영역을 모두 덮는 경계 상자. 둘 다 없으면 null */
export const computeCoveredBounds = (cellKeys: Iterable<string>, base: BoundingBox | null): BoundingBox | null => {
  let bounds: BoundingBox | null = base ? { ...base } : null;

  for (const key of cellKeys) {
    const parsed = parseCellKey(key);

    if (!parsed) {
      continue;
    }

    const cell: BoundingBox = {
      south: parsed[1] / CELL_FACTOR,
      west: parsed[0] / CELL_FACTOR,
      north: (parsed[1] + 1) / CELL_FACTOR,
      east: (parsed[0] + 1) / CELL_FACTOR,
    };

    bounds = bounds
      ? {
          south: Math.min(bounds.south, cell.south),
          west: Math.min(bounds.west, cell.west),
          north: Math.max(bounds.north, cell.north),
          east: Math.max(bounds.east, cell.east),
        }
      : cell;
  }

  return bounds;
};
