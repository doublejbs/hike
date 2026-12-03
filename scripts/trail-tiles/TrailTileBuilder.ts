import type { EncodedTrailTile } from '../../src/shared/domain/trailtile/TrailTileFormat';
import {
  encodeTrailTile,
  formatTrailTileCellKey,
  roundTrailTileCoordinate,
  toTrailTileCellIndex,
  toTrailTileCellKey,
  TRAIL_TILE_CELL_DEGREES,
  TRAIL_TILE_VERSION,
} from '../../src/shared/domain/trailtile/TrailTileFormat';
import type { TrailTileManifest } from '../../src/shared/domain/trailtile/TrailTileManifest';
import {
  KFS_REFERENCE_DATE,
  TRAIL_TILE_ATTRIBUTION,
  TRAIL_TILE_COVERAGE,
  TRAIL_TILE_LICENSE,
} from '../../src/shared/domain/trailtile/TrailTileManifest';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import type { Poi } from '../../src/shared/model/Poi';
import type { Trail } from '../../src/shared/model/Trail';

export interface BuildTrailTilesInput {
  trails: Trail[];
  pois: Poi[];
  /** 생성 시각 (ISO) */
  builtAt: string;
  /** OSM 추출본 복제 시각 (ISO). 모르면 null */
  osmTimestamp: string | null;
}

export interface BuildTrailTilesResult {
  manifest: TrailTileManifest;
  /** 칸 키 → 칸 파일 (칸 키 정렬 순) */
  tiles: Map<string, EncodedTrailTile>;
}

/** 칸 경계 = 칸 번호 / 이 값 (1/0.1 = 10, 정확한 정수라 경계 좌표 오차가 작다) */
const CELL_FACTOR = 1 / TRAIL_TILE_CELL_DEGREES;

interface CellContent {
  trails: Trail[];
  pois: Poi[];
}

/** 타일에 저장되는 좌표(소수 6자리)로 바꾼다 — 앱이 받는 좌표와 같은 칸에 배정하기 위해 */
const roundPoint = (point: GeoPoint): GeoPoint => ({
  lng: roundTrailTileCoordinate(point.lng),
  lat: roundTrailTileCoordinate(point.lat),
});

/** 한 축에서 다음 칸 경계까지의 진행률(t)을 구한다. 움직이지 않는 축은 Infinity */
const computeBoundaryT = (start: number, delta: number, cellIndex: number, step: number): number => {
  if (step === 0) {
    return Infinity;
  }

  const boundary = (step > 0 ? cellIndex + 1 : cellIndex) / CELL_FACTOR;

  return (boundary - start) / delta;
};

/**
 * 선분 a→b가 지나는 칸 키를 모두 더한다 (Amanatides–Woo 격자 순회).
 * 시작·끝 칸은 toTrailTileCellKey와 같은 floor로 정하고, 축마다 남은 칸 수만큼만 움직여
 * 경계 위 부동소수 오차가 있어도 끝 칸에서 정확히 멈춘다. 모서리를 정확히 지나면 한 축씩 움직여 이웃 칸 하나가 더 들어갈 수 있다.
 * 선분이 내부·변을 지나는 칸은 빠지지 않는다(모서리 한 점만 닿는 대각선 칸은 빠질 수 있다)
 */
const addSegmentCellKeys = (keys: Set<string>, a: GeoPoint, b: GeoPoint): void => {
  let lngIndex = toTrailTileCellIndex(a.lng);
  let latIndex = toTrailTileCellIndex(a.lat);
  const endLngIndex = toTrailTileCellIndex(b.lng);
  const endLatIndex = toTrailTileCellIndex(b.lat);
  const lngStep = Math.sign(endLngIndex - lngIndex);
  const latStep = Math.sign(endLatIndex - latIndex);
  const deltaLng = b.lng - a.lng;
  const deltaLat = b.lat - a.lat;
  let remainingLng = Math.abs(endLngIndex - lngIndex);
  let remainingLat = Math.abs(endLatIndex - latIndex);

  keys.add(toTrailTileCellKey(a.lng, a.lat));

  while (remainingLng > 0 || remainingLat > 0) {
    const lngT = remainingLng > 0 ? computeBoundaryT(a.lng, deltaLng, lngIndex, lngStep) : Infinity;
    const latT = remainingLat > 0 ? computeBoundaryT(a.lat, deltaLat, latIndex, latStep) : Infinity;

    if (lngT <= latT) {
      lngIndex += lngStep;
      remainingLng -= 1;
    } else {
      latIndex += latStep;
      remainingLat -= 1;
    }

    keys.add(formatTrailTileCellKey(lngIndex, latIndex));
  }
};

/** 등산로가 지나는 칸 키: 반올림한 좌표의 선분마다 지나는 칸 모두 */
const collectTrailCellKeys = (points: GeoPoint[]): Set<string> => {
  const keys = new Set<string>();
  const rounded = points.map(roundPoint);

  rounded.forEach((point, index) => {
    const next = rounded[index + 1];

    if (next === undefined) {
      keys.add(toTrailTileCellKey(point.lng, point.lat));

      return;
    }

    addSegmentCellKeys(keys, point, next);
  });

  return keys;
};

/** 등산로·POI를 0.1° 칸으로 나눠 칸 파일과 매니페스트를 만든다 (F17). 등산로나 POI가 있는 칸만 만든다 */
export const buildTrailTiles = ({
  trails,
  pois,
  builtAt,
  osmTimestamp,
}: BuildTrailTilesInput): BuildTrailTilesResult => {
  const cells = new Map<string, CellContent>();

  const readCell = (key: string): CellContent => {
    let cell = cells.get(key);

    if (!cell) {
      cell = { trails: [], pois: [] };
      cells.set(key, cell);
    }

    return cell;
  };

  for (const trail of trails) {
    for (const key of collectTrailCellKeys(trail.points)) {
      readCell(key).trails.push(trail);
    }
  }

  for (const poi of pois) {
    const point = roundPoint(poi.point);

    readCell(toTrailTileCellKey(point.lng, point.lat)).pois.push(poi);
  }

  const sortedKeys = [...cells.keys()].sort();
  const tiles = new Map<string, EncodedTrailTile>();

  for (const key of sortedKeys) {
    tiles.set(key, encodeTrailTile({ ...(cells.get(key) as CellContent), builtAt }));
  }

  const manifest: TrailTileManifest = {
    version: TRAIL_TILE_VERSION,
    builtAt,
    osmTimestamp,
    kfsReferenceDate: KFS_REFERENCE_DATE,
    license: TRAIL_TILE_LICENSE,
    attribution: TRAIL_TILE_ATTRIBUTION,
    coverage: { ...TRAIL_TILE_COVERAGE },
    cells: sortedKeys,
  };

  return { manifest, tiles };
};
