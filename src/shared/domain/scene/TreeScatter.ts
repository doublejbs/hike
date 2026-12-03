import type { GeoPoint } from '../../model/GeoPoint';
import { HASH_SEED, UINT32_RANGE, combineHash32, finalizeHash32 } from '../../util/MathUtil';
import { EARTH_RADIUS_METERS } from '../geo/GeoMath';
import { simplifyPath } from '../geo/PathSimplifier';

interface TreeScatterOptions {
  /** 등산로 경로 */
  path: GeoPoint[];
  /** 경로 양쪽 회랑 폭 (m). 이보다 먼 곳에는 심지 않는다 */
  corridorMeters: number;
  /** 격자 간격 (m). 한 칸에 최대 한 그루 */
  spacingMeters: number;
  /** 등산로 여유 거리 (m). 이보다 가까운 곳은 비운다 */
  clearanceMeters: number;
  /** 같은 시드면 같은 배치 */
  seed: number;
  /** 최대 그루 수. 넘으면 칸별 고정 순위가 낮은 것부터 남긴다(경로 전체에 고르게) */
  maxCount: number;
}

/** 나무 후보 하나 */
export interface TreeCandidatePoint {
  point: GeoPoint;
  /**
   * 솎기 순위 [0, 1). 격자 칸(시드·칸 인덱스)으로만 정해지므로 경로가 바뀌어도 같은 칸은 같은 순위다.
   * 개수를 줄일 때 순위가 작은 것부터 남기면 같은 장소의 나무가 유지된다.
   */
  rank: number;
}

/** 국지 평면(m) 좌표 */
interface PlanePoint {
  x: number;
  y: number;
}

/** 후보 생성·거리 계산 단위 구간 */
interface PlaneSegment {
  start: PlanePoint;
  end: PlanePoint;
  /** 경로 시작점에서 이 구간 시작까지 거리 (m) */
  offset: number;
  length: number;
}

interface TreeCandidate extends TreeCandidatePoint {
  /** 가장 가까운 경로 위치의 누적 거리 (m). 정렬 기준 */
  along: number;
  /** 같은 along·rank에서 순서를 고정하기 위한 격자 칸 키 */
  cellKey: number;
}

interface NearestResult {
  distanceSquared: number;
  segment: PlaneSegment;
}

/** 거리 인덱스 칸 하나: 칸 좌표와 그 칸에 등록된 구간 */
interface IndexCell {
  i: number;
  j: number;
  segments: PlaneSegment[];
}

interface Projection {
  project: (point: GeoPoint) => PlanePoint;
  unproject: (point: PlanePoint) => GeoPoint;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const METERS_PER_DEGREE_LAT = EARTH_RADIUS_METERS * DEG_TO_RAD;
const MIN_RING_SIDES = 3;
/** 격자 칸 키 인코딩용 오프셋·폭 (칸 인덱스 ±2^25 범위 → 키 < 2^52, 간격 1 m 이상이면 전 지구를 덮는다) */
const CELL_INDEX_OFFSET = 33_554_432;
const CELL_INDEX_SPAN = 67_108_864;
/** 거리 계산 구간 최대 길이 = 회랑 폭 × 이 값. 긴 대각선 구간의 인덱스 등록 범위(외접 사각형)가 커지는 것을 막는다 */
const MAX_PIECE_LENGTH_RATIO = 1;
/** 거리 인덱스 칸 = 회랑 폭 × 이 값 (작을수록 후보당 거리 계산 수가 준다) */
const INDEX_CELL_RATIO = 0.25;
/** 너무 가는 회랑에서 거리 인덱스 칸이 지나치게 작아지는 것을 막는다 (m) */
const MIN_INDEX_CELL_METERS = 20;
/**
 * 산포 전 경로 단순화 허용 오차 상한 (m). 단순화된 경로와 원 경로는 서로 이 거리 이내이므로
 * 회랑은 이만큼 좁히고 여유 거리는 이만큼 넓혀 판정해 원 경로 기준 회랑·여유를 지킨다 (실제 여유는 4–6 m).
 */
const SIMPLIFY_TOLERANCE_METERS = 1;
/** 칸별 해시 구분값 */
const JITTER_X_SALT = 1;
const JITTER_Y_SALT = 2;
const RANK_SALT = 3;

/** 식생색 판정 기준 */
const VEGETATION_MIN_BRIGHTNESS = 20;
const VEGETATION_MAX_BRIGHTNESS = 170;
/** 초록 우세 지수(2g − r − b) 최소값 */
const VEGETATION_MIN_EXCESS_GREEN = 12;

/** 시드·칸 인덱스·구분값으로 정해지는 [0, 1) 난수 (가변 인자 배열을 만들지 않는 고정 4인자 해시) */
const hashCell = (seed: number, i: number, j: number, salt: number): number =>
  finalizeHash32(combineHash32(combineHash32(combineHash32(combineHash32(HASH_SEED, seed), i), j), salt)) /
  UINT32_RANGE;

const encodeCell = (i: number, j: number): number =>
  (i + CELL_INDEX_OFFSET) * CELL_INDEX_SPAN + (j + CELL_INDEX_OFFSET);

/** 거리 계산용: 경로 중심 위도 기준 등장방형 투영 (후보 위치에는 쓰지 않는다) */
const createProjection = (path: GeoPoint[]): Projection => {
  const origin = path[0]!;
  const meanLat = path.reduce((sum, point) => sum + point.lat, 0) / path.length;
  const metersPerDegreeLng = METERS_PER_DEGREE_LAT * Math.cos(meanLat * DEG_TO_RAD);

  return {
    project: (point) => ({
      x: (point.lng - origin.lng) * metersPerDegreeLng,
      y: (point.lat - origin.lat) * METERS_PER_DEGREE_LAT,
    }),
    unproject: (point) => ({
      lng: origin.lng + point.x / metersPerDegreeLng,
      lat: origin.lat + point.y / METERS_PER_DEGREE_LAT,
    }),
  };
};

/**
 * 고정 원점(경위도 0°) 격자: 행 j는 위도 [j·Δlat, (j+1)·Δlat), 행마다 그 위도의 경도 간격을 쓴다.
 * 경로와 무관한 전역 격자이므로 경로를 조금 바꿔도 같은 장소의 후보 위치·순위가 그대로다.
 */
const createGrid = (spacingMeters: number) => {
  const latStep = spacingMeters / METERS_PER_DEGREE_LAT;

  return {
    latStep,
    resolveLngStep: (j: number): number =>
      spacingMeters / (METERS_PER_DEGREE_LAT * Math.cos((j + 0.5) * latStep * DEG_TO_RAD)),
  };
};

/** 경로를 maxLength 이하 조각으로 나눠 누적 거리와 함께 돌려준다 */
const buildSegments = (points: PlanePoint[], maxLength: number): PlaneSegment[] => {
  const segments: PlaneSegment[] = [];
  let offset = 0;

  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);

    if (length === 0) {
      continue;
    }

    const count = Math.max(1, Math.ceil(length / maxLength));

    for (let k = 0; k < count; k += 1) {
      const t0 = k / count;
      const t1 = (k + 1) / count;

      segments.push({
        start: { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 },
        end: { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 },
        offset: offset + length * t0,
        length: length / count,
      });
    }

    offset += length;
  }

  return segments;
};

/** 점에서 구간까지 거리 제곱과 수선의 발 비율 */
const measureToSegment = (point: PlanePoint, segment: PlaneSegment): { distanceSquared: number; t: number } => {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared),
        );
  const footX = segment.start.x + dx * t - point.x;
  const footY = segment.start.y + dy * t - point.y;

  return { distanceSquared: footX * footX + footY * footY, t };
};

/**
 * 구간을 "중심이 구간에서 회랑 + 칸 반대각선 이내인" 인덱스 칸에만 등록한다.
 * 칸 안 어느 점이든 회랑 안에 있는 구간은 모두 그 칸에 등록되므로, 칸 버킷만 보면 회랑 안 최근접 구간을 찾을 수 있다.
 */
const buildSegmentIndex = (segments: PlaneSegment[], cellSize: number, corridor: number): Map<number, IndexCell> => {
  const index = new Map<number, IndexCell>();
  const reach = corridor + cellSize * Math.SQRT1_2;
  const reachSquared = reach * reach;

  for (const segment of segments) {
    const minI = Math.floor((Math.min(segment.start.x, segment.end.x) - reach) / cellSize);
    const maxI = Math.floor((Math.max(segment.start.x, segment.end.x) + reach) / cellSize);
    const minJ = Math.floor((Math.min(segment.start.y, segment.end.y) - reach) / cellSize);
    const maxJ = Math.floor((Math.max(segment.start.y, segment.end.y) + reach) / cellSize);

    for (let i = minI; i <= maxI; i += 1) {
      for (let j = minJ; j <= maxJ; j += 1) {
        const center = { x: (i + 0.5) * cellSize, y: (j + 0.5) * cellSize };

        if (measureToSegment(center, segment).distanceSquared > reachSquared) {
          continue;
        }

        const key = encodeCell(i, j);
        const cell = index.get(key);

        if (cell) {
          cell.segments.push(segment);
        } else {
          index.set(key, { i, j, segments: [segment] });
        }
      }
    }
  }

  return index;
};

/** 칸에 등록된 구간 중 가장 가까운 구간 */
const findNearest = (point: PlanePoint, segments: PlaneSegment[]): NearestResult | null => {
  let nearest: NearestResult | null = null;

  for (const segment of segments) {
    const { distanceSquared } = measureToSegment(point, segment);

    if (!nearest || distanceSquared < nearest.distanceSquared) {
      nearest = { distanceSquared, segment };
    }
  }

  return nearest;
};

/**
 * 순위(rank)가 작은 maxCount개만 남기고 입력 순서를 유지한다. 같은 순위(해시 충돌)는 앞에 있는 것이 남는다.
 * 칸 순위는 경로와 무관하므로 경로가 조금 바뀌어도 남는 칸이 거의 같다.
 */
export const keepLowestRanks = <T extends TreeCandidatePoint>(items: T[], maxCount: number): T[] => {
  const limit = Math.max(0, Math.floor(maxCount));

  if (items.length <= limit) {
    return items;
  }

  if (limit === 0) {
    return [];
  }

  // 객체 정렬 대신 순위만 typed array로 정렬해 경계값을 구한다
  const ranks = Float64Array.from(items, (item) => item.rank).sort();
  const threshold = ranks[limit - 1]!;
  let belowCount = 0;

  for (const item of items) {
    if (item.rank < threshold) {
      belowCount += 1;
    }
  }

  let tieSlots = limit - belowCount;

  return items.filter((item) => {
    if (item.rank < threshold) {
      return true;
    }

    if (item.rank === threshold && tieSlots > 0) {
      tieSlots -= 1;

      return true;
    }

    return false;
  });
};

/**
 * 경로 회랑 안에 결정적(시드 고정) 분포로 나무 후보를 만든다.
 * 고정 원점 전역 격자 칸마다 지터를 준 후보 하나를 두고, 회랑 밖·등산로 여유 거리 안은 뺀다.
 * 칸 위치·순위는 시드와 칸 인덱스로만 정해지므로 같은 칸은 한 번만 놓이고, 경로가 바뀌어도 같은 장소는 같은 위치다.
 * 거리 판정은 단순화한 경로로 하되 단순화 오차만큼 보수적으로 판정해 원 경로 기준 회랑·여유 거리를 지킨다.
 * 결과는 경로 진행 순이며, maxCount를 넘으면 순위가 작은 것부터 남긴다.
 */
export const scatterTreeCandidates = ({
  path,
  corridorMeters,
  spacingMeters,
  clearanceMeters,
  seed,
  maxCount,
}: TreeScatterOptions): TreeCandidatePoint[] => {
  if (path.length < 2 || !(spacingMeters > 0) || !(corridorMeters > 0) || !(maxCount >= 1)) {
    return [];
  }

  const clearance = Math.max(0, clearanceMeters);

  if (clearance >= corridorMeters) {
    return [];
  }

  const tolerance = Math.min(SIMPLIFY_TOLERANCE_METERS, (corridorMeters - clearance) / 4);
  const simplified = simplifyPath(path, tolerance);
  const { project, unproject } = createProjection(simplified);
  const segments = buildSegments(simplified.map(project), corridorMeters * MAX_PIECE_LENGTH_RATIO);

  if (segments.length === 0) {
    return [];
  }

  const indexCellSize = Math.max(MIN_INDEX_CELL_METERS, corridorMeters * INDEX_CELL_RATIO);
  const index = buildSegmentIndex(segments, indexCellSize, corridorMeters);
  const maxDistanceSquared = (corridorMeters - tolerance) ** 2;
  const minDistanceSquared = (clearance + tolerance) ** 2;
  const grid = createGrid(spacingMeters);
  const candidates: TreeCandidate[] = [];

  // 인덱스 칸마다 그 칸에 떨어지는 격자 후보만 본다: 회랑 띠 넓이만큼만 훑고, 후보는 자기 칸에서 한 번만 다룬다
  for (const cell of index.values()) {
    const southWest = unproject({ x: cell.i * indexCellSize, y: cell.j * indexCellSize });
    const northEast = unproject({ x: (cell.i + 1) * indexCellSize, y: (cell.j + 1) * indexCellSize });
    const minJ = Math.floor(southWest.lat / grid.latStep) - 1;
    const maxJ = Math.floor(northEast.lat / grid.latStep);

    for (let j = minJ; j <= maxJ; j += 1) {
      const lngStep = grid.resolveLngStep(j);
      const minI = Math.floor(southWest.lng / lngStep) - 1;
      const maxI = Math.floor(northEast.lng / lngStep);

      for (let i = minI; i <= maxI; i += 1) {
        const point = {
          lng: (i + hashCell(seed, i, j, JITTER_X_SALT)) * lngStep,
          lat: (j + hashCell(seed, i, j, JITTER_Y_SALT)) * grid.latStep,
        };
        const plane = project(point);

        if (Math.floor(plane.x / indexCellSize) !== cell.i || Math.floor(plane.y / indexCellSize) !== cell.j) {
          continue;
        }

        const nearest = findNearest(plane, cell.segments);

        if (
          !nearest ||
          nearest.distanceSquared > maxDistanceSquared ||
          nearest.distanceSquared < minDistanceSquared
        ) {
          continue;
        }

        const { t } = measureToSegment(plane, nearest.segment);

        candidates.push({
          point,
          rank: hashCell(seed, i, j, RANK_SALT),
          along: nearest.segment.offset + nearest.segment.length * t,
          cellKey: encodeCell(i, j),
        });
      }
    }
  }

  return keepLowestRanks(candidates, maxCount)
    .sort((a, b) => a.along - b.along || a.cellKey - b.cellKey)
    .map(({ point, rank }) => ({ point, rank }));
};

/** scatterTreeCandidates의 위치만 (경로 진행 순) */
export const scatterTreePoints = (options: TreeScatterOptions): GeoPoint[] =>
  scatterTreeCandidates(options).map((candidate) => candidate.point);

/** 위성영상 픽셀이 식생(녹색 우세·너무 어둡거나 밝지 않음)인지 판정한다 */
export const isVegetationColor = (r: number, g: number, b: number): boolean => {
  const brightness = Math.max(r, g, b);

  if (brightness < VEGETATION_MIN_BRIGHTNESS || brightness > VEGETATION_MAX_BRIGHTNESS) {
    return false;
  }

  return g >= r && g > b && 2 * g - r - b >= VEGETATION_MIN_EXCESS_GREEN;
};

/** 중심에서 radiusMeters 떨어진 정다각형 닫힌 링 (sides + 1개 점, 첫 점 = 끝 점) */
export const buildTreeRing = (point: GeoPoint, radiusMeters: number, sides: number): GeoPoint[] => {
  const count = Math.max(MIN_RING_SIDES, Math.floor(sides));
  const latOffset = (radiusMeters / EARTH_RADIUS_METERS) * RAD_TO_DEG;
  const lngOffset = latOffset / Math.cos(point.lat * DEG_TO_RAD);
  const ring: GeoPoint[] = [];

  for (let k = 0; k < count; k += 1) {
    const angle = (2 * Math.PI * k) / count;

    ring.push({ lng: point.lng + lngOffset * Math.sin(angle), lat: point.lat + latOffset * Math.cos(angle) });
  }

  ring.push({ ...ring[0]! });

  return ring;
};
