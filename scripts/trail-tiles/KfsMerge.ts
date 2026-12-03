import { computePathLength, interpolatePoint } from '../../src/shared/domain/geo/GeoMath';
import { deriveKfsNodeId } from '../../src/shared/domain/trailtile/TrailTileFormat';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import type { Poi } from '../../src/shared/model/Poi';
import { PoiKind } from '../../src/shared/model/PoiKind';
import type { Trail } from '../../src/shared/model/Trail';
import { TrailKind } from '../../src/shared/model/TrailKind';
import type { KfsSegment, KfsSpot } from './KfsReader';
import type { SpatialGrid } from './SpatialGrid';
import {
  computeLocalDistance,
  computeLocalDistanceToSegment,
  createSpatialGridBuilder,
  visitSpatialGrid,
} from './SpatialGrid';

export interface MergeKfsInput {
  osm: { trails: Trail[]; pois: Poi[] };
  kfs: { segments: KfsSegment[]; spots: KfsSpot[] };
}

export interface MergeKfsStats {
  /** OSM 노드에 잇지 못한 산림청 조각 끝점 수 (조각마다 처음·마지막 점) */
  unsnappedEndpoints: number;
}

export interface MergeKfsResult {
  trails: Trail[];
  pois: Poi[];
  stats: MergeKfsStats;
}

interface KfsTrailBuild {
  trail: Trail;
  /** OSM 노드에 잇지 못한 끝점 수 (0–2) */
  unsnappedEndpoints: number;
}

interface ConvertedSegments {
  trails: Trail[];
  unsnappedEndpoints: number;
}

/** 산림청 구간 끝점끼리 같은 점으로 합치는 거리 (m) */
const ENDPOINT_MERGE_METERS = 3;
/** 선분을 이 길이 이하로 등분해 점을 끼운다 (m) */
const DENSIFY_STEP_METERS = 10;
/** OSM 등산로 선분에서 이 거리 안이면 "덮임" (m) */
const COVERAGE_METERS = 20;
/** 남긴 조각이 이보다 짧으면 버린다 (m) */
const MIN_PIECE_METERS = 50;
/** 조각 끝점을 OSM 노드로 바꾸는 거리 (m) */
const SNAP_METERS = 25;
/** 같은 종류의 OSM POI가 이 안에 있으면 산림청 지점을 버린다 (m) */
const POI_DEDUPE_METERS = 100;

/** OSM 선분 색인 칸 (≈ 50 m) */
const SEGMENT_CELL_DEGREES = 0.0005;
/** 산림청 끝점 색인 칸 (≈ 10 m, 합치는 거리 3 m보다 크다) */
const ENDPOINT_CELL_DEGREES = 0.0001;
/** OSM POI 색인 칸 (≈ 100 m) */
const POI_CELL_DEGREES = 0.001;

const KFS_TRAIL_ID_PREFIX = 'kfs';
const KFS_SPOT_ID_PREFIX = 'kfs-spot';

const SHELTER_DETAIL = '대피소';
const SPRING_CATEGORY = '음수대';
const SPRING_DETAILS = ['약수터', '샘터'];
const VIEWPOINT_CATEGORY = '조망점';
const PARKING_DETAIL = '주차장';

/** OSM 등산로 선분 색인: 선분 번호 s = trails[segmentTrails[s]]의 점 segmentPoints[s] → 그다음 점 */
interface OsmSegmentIndex {
  trails: Trail[];
  segmentTrails: Int32Array;
  segmentPoints: Int32Array;
  grid: SpatialGrid;
}

interface SnapTarget {
  point: GeoPoint;
  nodeId: string;
}

const buildOsmSegmentIndex = (trails: Trail[]): OsmSegmentIndex => {
  let segmentCount = 0;

  for (const trail of trails) {
    segmentCount += Math.max(0, trail.points.length - 1);
  }

  const segmentTrails = new Int32Array(segmentCount);
  const segmentPoints = new Int32Array(segmentCount);
  const builder = createSpatialGridBuilder(SEGMENT_CELL_DEGREES);
  let segment = 0;

  trails.forEach((trail, trailIndex) => {
    for (let pointIndex = 0; pointIndex < trail.points.length - 1; pointIndex += 1) {
      segmentTrails[segment] = trailIndex;
      segmentPoints[segment] = pointIndex;
      builder.addSegment(
        segment,
        trail.points[pointIndex] as GeoPoint,
        trail.points[pointIndex + 1] as GeoPoint,
      );
      segment += 1;
    }
  });

  return { trails, segmentTrails, segmentPoints, grid: builder.build() };
};

const readSegmentStart = (index: OsmSegmentIndex, segment: number): number =>
  index.segmentPoints[segment] as number;

const readSegmentTrail = (index: OsmSegmentIndex, segment: number): Trail =>
  index.trails[index.segmentTrails[segment] as number] as Trail;

/** OSM 등산로 선분에서 COVERAGE_METERS 안인지 */
const checkCovered = (index: OsmSegmentIndex, point: GeoPoint): boolean => {
  let covered = false;

  visitSpatialGrid(index.grid, point, COVERAGE_METERS, (segment) => {
    const trail = readSegmentTrail(index, segment);
    const start = readSegmentStart(index, segment);
    const distance = computeLocalDistanceToSegment(
      point,
      trail.points[start] as GeoPoint,
      trail.points[start + 1] as GeoPoint,
    );

    covered = distance <= COVERAGE_METERS;

    return covered;
  });

  return covered;
};

/** SNAP_METERS 안에서 가장 가까운 OSM 등산로 노드 (없으면 null) */
const findSnapTarget = (index: OsmSegmentIndex, point: GeoPoint): SnapTarget | null => {
  let best: SnapTarget | null = null;
  let bestDistance = SNAP_METERS;

  // 노드는 어느 선분의 끝점이므로, 노드가 SNAP_METERS 안이면 그 선분도 SNAP_METERS 안 칸에 있다
  visitSpatialGrid(index.grid, point, SNAP_METERS, (segment) => {
    const trail = readSegmentTrail(index, segment);
    const start = readSegmentStart(index, segment);

    for (const pointIndex of [start, start + 1]) {
      const candidate = trail.points[pointIndex] as GeoPoint;
      const distance = computeLocalDistance(point, candidate);

      if (distance <= bestDistance) {
        bestDistance = distance;
        best = { point: candidate, nodeId: trail.nodeIds[pointIndex] as string };
      }
    }
  });

  return best;
};

/** 산림청 path 끝점 합치기: 3 m 안에 먼저 나온 끝점이 있으면 그 좌표로, 없으면 새 기준 끝점으로 등록한다 */
const createEndpointMerger = (): ((point: GeoPoint) => GeoPoint) => {
  const cells = new Map<string, number[]>();
  const endpoints: GeoPoint[] = [];

  const toCell = (lng: number, lat: number): string =>
    `${Math.floor(lng / ENDPOINT_CELL_DEGREES)}_${Math.floor(lat / ENDPOINT_CELL_DEGREES)}`;

  return (point: GeoPoint): GeoPoint => {
    const lngIndex = Math.floor(point.lng / ENDPOINT_CELL_DEGREES);
    const latIndex = Math.floor(point.lat / ENDPOINT_CELL_DEGREES);
    let earliest = -1;

    for (let dLng = -1; dLng <= 1; dLng += 1) {
      for (let dLat = -1; dLat <= 1; dLat += 1) {
        for (const candidate of cells.get(`${lngIndex + dLng}_${latIndex + dLat}`) ?? []) {
          const isEarlier = earliest === -1 || candidate < earliest;

          if (
            isEarlier &&
            computeLocalDistance(point, endpoints[candidate] as GeoPoint) <= ENDPOINT_MERGE_METERS
          ) {
            earliest = candidate;
          }
        }
      }
    }

    if (earliest !== -1) {
      return endpoints[earliest] as GeoPoint;
    }

    const key = toCell(point.lng, point.lat);
    const bucket = cells.get(key);

    endpoints.push(point);

    if (bucket) {
      bucket.push(endpoints.length - 1);
    } else {
      cells.set(key, [endpoints.length - 1]);
    }

    return point;
  };
};

/** 선분마다 ceil(길이 / 10 m)등분해 점을 끼운다 (원래 꼭짓점은 그대로) */
const densifyPath = (path: GeoPoint[]): GeoPoint[] => {
  const [first] = path;

  if (first === undefined) {
    return [];
  }

  const points: GeoPoint[] = [first];

  for (let index = 1; index < path.length; index += 1) {
    const a = path[index - 1] as GeoPoint;
    const b = path[index] as GeoPoint;
    const parts = Math.max(1, Math.ceil(computeLocalDistance(a, b) / DENSIFY_STEP_METERS));

    for (let part = 1; part < parts; part += 1) {
      points.push(interpolatePoint(a, b, part / parts));
    }

    points.push(b);
  }

  return points;
};

/** 덮이지 않은 점이 이어진 구간마다, 앞뒤로 이웃한 덮인 점 하나씩을 포함한 조각 */
const splitUncoveredPieces = (points: GeoPoint[], covered: boolean[]): GeoPoint[][] => {
  const pieces: GeoPoint[][] = [];
  let index = 0;

  while (index < points.length) {
    if (covered[index]) {
      index += 1;
      continue;
    }

    const runStart = index;

    while (index < points.length && !covered[index]) {
      index += 1;
    }

    const start = Math.max(0, runStart - 1);
    const end = Math.min(points.length - 1, index);

    pieces.push(points.slice(start, end + 1));
  }

  return pieces;
};

/** 조각을 산림청 등산로로: 끝점이 OSM 노드 25 m 안이면 그 노드로, 나머지 노드 id는 좌표에서 만든다 */
const buildKfsTrail = (
  index: OsmSegmentIndex,
  piece: GeoPoint[],
  id: string,
  name: string | undefined,
): KfsTrailBuild => {
  const points = [...piece];
  const nodeIds = points.map((point) => deriveKfsNodeId(point));
  let unsnappedEndpoints = 0;

  for (const endIndex of [0, points.length - 1]) {
    const target = findSnapTarget(index, points[endIndex] as GeoPoint);

    if (target) {
      points[endIndex] = { lng: target.point.lng, lat: target.point.lat };
      nodeIds[endIndex] = target.nodeId;
    } else {
      unsnappedEndpoints += 1;
    }
  }

  const trail: Trail = { id, kind: TrailKind.PATH, points, nodeIds };

  if (name !== undefined) {
    trail.name = name;
  }

  return { trail, unsnappedEndpoints };
};

const convertSegments = (index: OsmSegmentIndex, segments: KfsSegment[]): ConvertedSegments => {
  const trails: Trail[] = [];
  let unsnappedEndpoints = 0;
  const mergeEndpoint = createEndpointMerger();

  for (const segment of segments) {
    let pieceNumber = 0;

    for (const path of segment.paths) {
      if (path.length < 2) {
        continue;
      }

      const merged = [...path];

      merged[0] = mergeEndpoint(path[0] as GeoPoint);
      merged[merged.length - 1] = mergeEndpoint(path[path.length - 1] as GeoPoint);

      const points = densifyPath(merged);
      const covered = points.map((point) => checkCovered(index, point));

      for (const piece of splitUncoveredPieces(points, covered)) {
        if (piece.length < 2 || computePathLength(piece) < MIN_PIECE_METERS) {
          continue;
        }

        const id = `${KFS_TRAIL_ID_PREFIX}/${segment.mountainCode}/${segment.serial}/${pieceNumber}`;

        const built = buildKfsTrail(index, piece, id, segment.name);

        trails.push(built.trail);
        unsnappedEndpoints += built.unsnappedEndpoints;
        pieceNumber += 1;
      }
    }
  }

  return { trails, unsnappedEndpoints };
};

/** 산림청 지점 분류 (위에서부터 먼저 맞는 것). 나머지는 null */
const classifySpot = (spot: KfsSpot): PoiKind | null => {
  if (spot.details.includes(SHELTER_DETAIL)) {
    return PoiKind.SHELTER;
  }

  if (spot.category === SPRING_CATEGORY || spot.details.some((detail) => SPRING_DETAILS.includes(detail))) {
    return PoiKind.SPRING;
  }

  if (spot.category === VIEWPOINT_CATEGORY) {
    return PoiKind.VIEWPOINT;
  }

  if (spot.details.includes(PARKING_DETAIL)) {
    return PoiKind.PARKING;
  }

  return null;
};

const convertSpots = (osmPois: Poi[], spots: KfsSpot[]): Poi[] => {
  const builder = createSpatialGridBuilder(POI_CELL_DEGREES);

  osmPois.forEach((poi, poiIndex) => builder.addPoint(poiIndex, poi.point));

  const grid = builder.build();
  const pois: Poi[] = [];

  for (const spot of spots) {
    const kind = classifySpot(spot);

    if (kind === null) {
      continue;
    }

    let duplicated = false;

    visitSpatialGrid(grid, spot.point, POI_DEDUPE_METERS, (poiIndex) => {
      const osmPoi = osmPois[poiIndex] as Poi;

      duplicated =
        osmPoi.kind === kind && computeLocalDistance(spot.point, osmPoi.point) <= POI_DEDUPE_METERS;

      return duplicated;
    });

    if (!duplicated) {
      pois.push({
        id: `${KFS_SPOT_ID_PREFIX}/${spot.mountainCode}/${spot.serial}`,
        kind,
        point: { lng: spot.point.lng, lat: spot.point.lat },
      });
    }
  }

  return pois;
};

/**
 * 산림청 구간·지점을 OSM 등산로·POI에 더한다 (F17). OSM에 이미 있는 길(20 m 안)은 버리고, 남은 조각은 끝점을 OSM 노드에 잇는다.
 * 결과는 OSM 것을 그대로 앞에, 산림청 것을 뒤에 둔다
 */
export const mergeKfsIntoOsm = ({ osm, kfs }: MergeKfsInput): MergeKfsResult => {
  const index = buildOsmSegmentIndex(osm.trails);
  const kfsTrails = convertSegments(index, kfs.segments);
  const kfsPois = convertSpots(osm.pois, kfs.spots);

  return {
    trails: osm.trails.concat(kfsTrails.trails),
    pois: osm.pois.concat(kfsPois),
    stats: { unsnappedEndpoints: kfsTrails.unsnappedEndpoints },
  };
};
