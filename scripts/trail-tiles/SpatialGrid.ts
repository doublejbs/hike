import type { GeoPoint } from '../../src/shared/model/GeoPoint';

/*
 * 평면(등장방형) 근사 거리: 산림청 점 수십만 개 × 근처 OSM 선분마다 부르는 덮임·잇기·합치기 판정은
 * 생성 시간의 대부분을 차지한다. 판정 거리(3–100 m)에서는 하버사인(GeoMath.computeDistance)과 차이가 무시할 만하므로
 * 삼각함수를 줄인 이 근사를 쓴다. 덜 뜨거운 곳(조각 길이, 보간)은 GeoMath를 그대로 쓴다
 */

/** 위도 1°의 길이 (m). 수백 m 범위 판정에 쓰는 지역 등장방형 근사 */
export const METERS_PER_DEGREE_LAT = 111_320;

const DEGREES_TO_RADIANS = Math.PI / 180;

/** 칸 키 = 경도 칸 × 이 값 + 위도 칸 (위도 칸은 항상 이보다 작다) */
const CELL_KEY_FACTOR = 10_000_000;
const INITIAL_PAIR_CAPACITY = 1024;

/** 기준 위도에서 경도 1°의 길이 (m) */
export const computeMetersPerDegreeLng = (lat: number): number =>
  METERS_PER_DEGREE_LAT * Math.cos(lat * DEGREES_TO_RADIANS);

/** 두 점 사이 거리 (m, 중간 위도 기준 지역 근사) */
export const computeLocalDistance = (a: GeoPoint, b: GeoPoint): number => {
  const dx = (a.lng - b.lng) * computeMetersPerDegreeLng((a.lat + b.lat) / 2);
  const dy = (a.lat - b.lat) * METERS_PER_DEGREE_LAT;

  return Math.hypot(dx, dy);
};

/** 점에서 선분까지 거리 (m, 점의 위도 기준 지역 근사) */
export const computeLocalDistanceToSegment = (point: GeoPoint, a: GeoPoint, b: GeoPoint): number => {
  const metersPerLng = computeMetersPerDegreeLng(point.lat);
  const ax = (a.lng - point.lng) * metersPerLng;
  const ay = (a.lat - point.lat) * METERS_PER_DEGREE_LAT;
  const bx = (b.lng - point.lng) * metersPerLng;
  const by = (b.lat - point.lat) * METERS_PER_DEGREE_LAT;
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return Math.hypot(ax, ay);
  }

  // 원점(점)에서 선분에 내린 수선의 발 위치 (0–1로 자름)
  const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSquared));

  return Math.hypot(ax + t * dx, ay + t * dy);
};

/** 칸별 항목 번호를 CSR(offsets·items)로 담은 격자 색인 */
export interface SpatialGrid {
  cellDegrees: number;
  /** 칸 키 → 칸 번호 */
  cellIndexes: Map<number, number>;
  /** 칸 번호 i의 항목은 items[offsets[i] .. offsets[i + 1]) */
  offsets: Int32Array;
  items: Int32Array;
}

export interface SpatialGridBuilder {
  /** 점 하나를 그 칸에 넣는다 */
  addPoint: (item: number, point: GeoPoint) => void;
  /** 선분을 지나는 칸들에 넣는다 (칸 크기 절반 간격으로 나눈 점의 칸) */
  addSegment: (item: number, a: GeoPoint, b: GeoPoint) => void;
  build: () => SpatialGrid;
}

const toCellIndex = (degrees: number, cellDegrees: number): number => Math.floor(degrees / cellDegrees);

const toCellKey = (lngIndex: number, latIndex: number): number => lngIndex * CELL_KEY_FACTOR + latIndex;

/** 격자 색인을 만든다. 칸 크기는 도 단위 (예: 0.0005° ≈ 50 m) */
export const createSpatialGridBuilder = (cellDegrees: number): SpatialGridBuilder => {
  const cellIndexes = new Map<number, number>();
  let pairCells = new Int32Array(INITIAL_PAIR_CAPACITY);
  let pairItems = new Int32Array(INITIAL_PAIR_CAPACITY);
  let pairCount = 0;

  const pushPair = (cellKey: number, item: number): void => {
    let cellIndex = cellIndexes.get(cellKey);

    if (cellIndex === undefined) {
      cellIndex = cellIndexes.size;
      cellIndexes.set(cellKey, cellIndex);
    }

    if (pairCount === pairCells.length) {
      const grownCells = new Int32Array(pairCells.length * 2);
      const grownItems = new Int32Array(pairItems.length * 2);

      grownCells.set(pairCells);
      grownItems.set(pairItems);
      pairCells = grownCells;
      pairItems = grownItems;
    }

    pairCells[pairCount] = cellIndex;
    pairItems[pairCount] = item;
    pairCount += 1;
  };

  const addPoint = (item: number, point: GeoPoint): void => {
    pushPair(toCellKey(toCellIndex(point.lng, cellDegrees), toCellIndex(point.lat, cellDegrees)), item);
  };

  const addSegment = (item: number, a: GeoPoint, b: GeoPoint): void => {
    const span = Math.max(Math.abs(b.lng - a.lng), Math.abs(b.lat - a.lat));
    const steps = Math.max(1, Math.ceil(span / (cellDegrees / 2)));
    let previousKey = Number.NaN;

    for (let step = 0; step <= steps; step += 1) {
      // OSM 선분 전체(수백만 개)를 돌므로 GeoMath.interpolatePoint의 객체 생성 없이 직접 보간한다
      const t = step / steps;
      const lng = a.lng + (b.lng - a.lng) * t;
      const lat = a.lat + (b.lat - a.lat) * t;
      const cellKey = toCellKey(toCellIndex(lng, cellDegrees), toCellIndex(lat, cellDegrees));

      // 같은 칸에 연달아 넣지 않는다 (떨어진 두 번은 조회에서 중복 방문만 생긴다)
      if (cellKey !== previousKey) {
        pushPair(cellKey, item);
        previousKey = cellKey;
      }
    }
  };

  const build = (): SpatialGrid => {
    const offsets = new Int32Array(cellIndexes.size + 1);

    for (let pair = 0; pair < pairCount; pair += 1) {
      const slot = (pairCells[pair] as number) + 1;

      offsets[slot] = (offsets[slot] as number) + 1;
    }

    for (let cell = 0; cell < cellIndexes.size; cell += 1) {
      offsets[cell + 1] = (offsets[cell + 1] as number) + (offsets[cell] as number);
    }

    const cursor = offsets.slice(0, cellIndexes.size);
    const items = new Int32Array(pairCount);

    for (let pair = 0; pair < pairCount; pair += 1) {
      const cell = pairCells[pair] as number;

      const position = cursor[cell] as number;

      items[position] = pairItems[pair] as number;
      cursor[cell] = position + 1;
    }

    return { cellDegrees, cellIndexes, offsets, items };
  };

  return { addPoint, addSegment, build };
};

/**
 * 점에서 radiusMeters 안일 수 있는 칸의 항목을 모두 방문한다 (같은 항목을 여러 번 방문할 수 있다).
 * 선분을 칸 크기 절반 간격으로 나눠 넣었으므로(선분 위 모든 점이 넣은 점에서 칸 1/4 안) 칸 절반만큼 여유를 더해 찾는다. visit이 true를 돌려주면 멈춘다
 */
export const visitSpatialGrid = (
  grid: SpatialGrid,
  point: GeoPoint,
  radiusMeters: number,
  visit: (item: number) => boolean | void,
): void => {
  const { cellDegrees, cellIndexes, offsets, items } = grid;
  const latMargin = radiusMeters / METERS_PER_DEGREE_LAT + cellDegrees / 2;
  const lngMargin = radiusMeters / computeMetersPerDegreeLng(point.lat) + cellDegrees / 2;
  const westIndex = toCellIndex(point.lng - lngMargin, cellDegrees);
  const eastIndex = toCellIndex(point.lng + lngMargin, cellDegrees);
  const southIndex = toCellIndex(point.lat - latMargin, cellDegrees);
  const northIndex = toCellIndex(point.lat + latMargin, cellDegrees);

  for (let lngIndex = westIndex; lngIndex <= eastIndex; lngIndex += 1) {
    for (let latIndex = southIndex; latIndex <= northIndex; latIndex += 1) {
      const cell = cellIndexes.get(toCellKey(lngIndex, latIndex));

      if (cell === undefined) {
        continue;
      }

      const end = offsets[cell + 1] as number;

      for (let index = offsets[cell] as number; index < end; index += 1) {
        if (visit(items[index] as number) === true) {
          return;
        }
      }
    }
  }
};
