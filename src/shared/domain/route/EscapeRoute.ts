import type { BoundingBox } from '../../model/BoundingBox';
import type { EscapeCheckpoint, EscapeRoute, ExitCandidate } from '../../model/EscapeRoute';
import { ExitKind } from '../../model/ExitKind';
import type { GeoPoint } from '../../model/GeoPoint';
import type { Poi } from '../../model/Poi';
import { PoiKind } from '../../model/PoiKind';
import { computeDistance, computeDistanceToSegment, computePathLength, projectOntoSegment } from '../geo/GeoMath';
import { MinHeap } from './MinHeap';
import type { TimetableWaypointSlots } from '../../model/TimetableWaypointSlots';
import { appendWaypointSlots } from './TimetableSettingsRules';
import type { TrailGraph } from './TrailGraph';
import { expandBoundsByMeters, findNearestNode, listGridCellKeysInBounds, listNodeIdsInBounds } from './TrailGraph';

/** 주차장 POI를 등산로 노드에 붙이는 최대 거리 (m) */
export const PARKING_SNAP_RADIUS_METERS = 150;
/** 고도 기준 후보(출발·도착 지점, 등산로 끝)의 고도 상한: 경로 최저 고도 + 이 값 (m) */
export const EXIT_MAX_ABOVE_ROUTE_MIN_METERS = 100;
/** 등산로 끝 이름에 쓸 POI를 찾는 반경 (m) */
export const TRAIL_END_POI_RADIUS_METERS = 300;
/** 이 거리 안의 후보는 하나로 합친다 (m) */
export const EXIT_MERGE_RADIUS_METERS = 100;
/** 경로를 따라 탈출로를 확인하는 간격 (m) */
export const ESCAPE_CHECK_INTERVAL_METERS = 500;
/** 고도를 구해 볼 등산로 끝(차수 1 노드)의 최대 개수 */
export const MAX_TRAIL_END_SAMPLES = 300;
/** 고도를 구해 볼 등산로 끝을 찾는 범위: 확인 지점 영역에서 이 거리 안 (m) */
export const TRAIL_END_SAMPLE_RADIUS_METERS = 3000;
/** 그래프 노드를 "경로 위 노드"로 볼 경로 선형까지의 최대 거리 (m) */
export const ROUTE_NODE_TOLERANCE_METERS = 5;
/** 500 m 확인 지점 노드를 경유점 자리로 볼 경유점 누적 거리와의 최대 차이 (m) — 다시 붙인 경유점은 노드에서 25 m까지 떨어질 수 있다 */
export const WAYPOINT_NODE_MATCH_METERS = 50;

export const PARKING_DEFAULT_NAME = '주차장';
export const ROUTE_START_EXIT_NAME = '출발 지점';
export const ROUTE_END_EXIT_NAME = '도착 지점';
export const TRAIL_END_DEFAULT_NAME = '등산로 끝';

/** 합칠 때의 우선순위 (작을수록 먼저 남는다) */
const EXIT_PRIORITY: Record<ExitKind, number> = {
  [ExitKind.PARKING]: 0,
  [ExitKind.ROUTE_START]: 1,
  [ExitKind.ROUTE_END]: 1,
  [ExitKind.TRAIL_END]: 2,
};

/** 경유점 (렌더러의 SnappedWaypoint와 같은 모양) */
export interface EscapeWaypoint {
  /** 그래프 밖(가져온 경로)이면 null */
  nodeId: string | null;
  point: GeoPoint;
}

/** 경로 고도 요약 (m). 모르면(경로 고도 분석 실패) NaN */
export interface RouteElevationSummary {
  min: number;
  start: number;
  end: number;
}

export interface ExitCandidateInput {
  graph: TrailGraph;
  pois: readonly Poi[];
  waypoints: readonly EscapeWaypoint[];
  /** 차수 1 노드 id (listTrailEndNodeIds — 호출자가 한 번 구해 넘긴다) */
  trailEndNodeIds: readonly string[];
  /** 노드 id → 고도 (m). 등산로 끝 판정에만 쓴다 (모르는 노드는 후보에서 뺀다) */
  nodeElevations: ReadonlyMap<string, number>;
  /** 경로 최저·출발·도착 고도. 최저 고도를 모르면 고도 기준 후보(출발·도착·등산로 끝)를 만들지 않는다 */
  routeElevations: RouteElevationSummary;
}

export interface EscapeRouteInput {
  graph: TrailGraph | null;
  waypoints: readonly EscapeWaypoint[];
  /** legs[i]는 waypoints[i] → waypoints[i + 1] 구간 좌표 */
  legs: readonly GeoPoint[][];
  candidates: readonly ExitCandidate[];
}

const copyPoint = (point: GeoPoint): GeoPoint => ({ lng: point.lng, lat: point.lat });

/** 경유점이 2개 이상이고 모두 그래프 노드에 붙어 있는지 (가져온 GPX·동서트레일은 false) */
export const isRouteOnGraph = (graph: TrailGraph | null, waypoints: readonly EscapeWaypoint[]): boolean =>
  graph !== null &&
  waypoints.length >= 2 &&
  waypoints.every((waypoint) => waypoint.nodeId !== null && graph.nodes.has(waypoint.nodeId));

/** 차수 1 노드(등산로 끝) id */
export const listTrailEndNodeIds = (graph: TrailGraph): string[] => {
  const ids: string[] = [];

  for (const [nodeId, node] of graph.nodes) {
    if (node.neighbors.size === 1) {
      ids.push(nodeId);
    }
  }

  return ids;
};

/** 고도 기준: 그 지점 고도 ≤ 경로 최저 고도 + 100 m (둘 중 하나라도 모르면 탈락) */
const isLowEnough = (elevation: number | undefined, routeMinElevation: number): boolean =>
  elevation !== undefined &&
  Number.isFinite(elevation) &&
  Number.isFinite(routeMinElevation) &&
  elevation <= routeMinElevation + EXIT_MAX_ABOVE_ROUTE_MIN_METERS;

const createNodeCandidate = (graph: TrailGraph, nodeId: string, kind: ExitKind, name: string): ExitCandidate | null => {
  const node = graph.nodes.get(nodeId);

  return node ? { nodeId, kind, name, point: copyPoint(node.point) } : null;
};

const findNearestNamedPoi = (pois: readonly Poi[], point: GeoPoint): Poi | null => {
  let best: Poi | null = null;
  let bestDistance = TRAIL_END_POI_RADIUS_METERS;

  for (const poi of pois) {
    if (!poi.name) {
      continue;
    }

    const distance = computeDistance(point, poi.point);

    if (distance <= bestDistance) {
      best = poi;
      bestDistance = distance;
    }
  }

  return best;
};

const collectParkingCandidates = (graph: TrailGraph, pois: readonly Poi[]): ExitCandidate[] =>
  pois.flatMap((poi) => {
    if (poi.kind !== PoiKind.PARKING) {
      return [];
    }

    const nearest = findNearestNode(graph, poi.point, PARKING_SNAP_RADIUS_METERS);

    return nearest
      ? [{ nodeId: nearest.nodeId, kind: ExitKind.PARKING, name: poi.name || PARKING_DEFAULT_NAME, point: nearest.point }]
      : [];
  });

/** 출발·도착 지점: 등산로 끝과 같은 고도 기준을 통과할 때만 (정상에서 끝나는 경로의 도착 지점은 하산 지점이 아니다) */
const collectRouteCandidates = ({ graph, waypoints, routeElevations }: ExitCandidateInput): ExitCandidate[] => {
  const startId = waypoints[0]?.nodeId;
  const endId = waypoints.length >= 2 ? waypoints.at(-1)?.nodeId : null;
  const start =
    startId && isLowEnough(routeElevations.start, routeElevations.min)
      ? createNodeCandidate(graph, startId, ExitKind.ROUTE_START, ROUTE_START_EXIT_NAME)
      : null;
  const end =
    endId && isLowEnough(routeElevations.end, routeElevations.min)
      ? createNodeCandidate(graph, endId, ExitKind.ROUTE_END, ROUTE_END_EXIT_NAME)
      : null;

  return [start, end].filter((candidate): candidate is ExitCandidate => candidate !== null);
};

const collectTrailEndCandidates = ({
  graph,
  pois,
  trailEndNodeIds,
  nodeElevations,
  routeElevations,
}: ExitCandidateInput): ExitCandidate[] => {
  if (!Number.isFinite(routeElevations.min)) {
    return [];
  }

  return trailEndNodeIds.flatMap((nodeId) => {
    const node = graph.nodes.get(nodeId);

    if (!node || !isLowEnough(nodeElevations.get(nodeId), routeElevations.min)) {
      return [];
    }

    const poi = findNearestNamedPoi(pois, node.point);
    const name = poi ? `${poi.name} 부근 ${TRAIL_END_DEFAULT_NAME}` : TRAIL_END_DEFAULT_NAME;

    return [{ nodeId, kind: ExitKind.TRAIL_END, name, point: copyPoint(node.point) }];
  });
};

/** 우선순위 순으로 보며, 이미 남긴 후보에서 100 m 안이면 버린다 (같은 우선순위는 먼저 나온 것) */
const mergeCandidates = (candidates: ExitCandidate[]): ExitCandidate[] => {
  const ordered = candidates
    .map((candidate, order) => ({ candidate, order }))
    .sort((a, b) => EXIT_PRIORITY[a.candidate.kind] - EXIT_PRIORITY[b.candidate.kind] || a.order - b.order);
  const kept: ExitCandidate[] = [];

  for (const { candidate } of ordered) {
    const isNearKept = kept.some((other) => computeDistance(other.point, candidate.point) <= EXIT_MERGE_RADIUS_METERS);

    if (!isNearKept) {
      kept.push(candidate);
    }
  }

  return kept;
};

/**
 * 하산 지점 후보 (F28-A): 주차장 POI 근처 노드, 고도가 낮은 경로 출발·도착 지점과 등산로 끝.
 * 서로 100 m 안의 후보는 하나로 합친다 (주차장 > 출발·도착 > 등산로 끝).
 * 등산로 타일·화면 영역 불러오기는 선형을 칸 경계에서 자르지 않으므로(걸치는 칸마다 전체 선형) 경계의 가짜 끝은 따로 거르지 않는다.
 * 산림청 등산로 조각처럼 다른 길에 붙지 않은 끝점도 차수 1이라 후보가 될 수 있고, 고도 기준이 높은 끝을 거른다
 */
export const collectExitCandidates = (input: ExitCandidateInput): ExitCandidate[] =>
  mergeCandidates([
    ...collectParkingCandidates(input.graph, input.pois),
    ...collectRouteCandidates(input),
    ...collectTrailEndCandidates(input),
  ]);

/** 경로 선분 하나 (구간 위치·누적 거리·경로 주변 노드를 거를 영역) */
interface RouteSegment {
  legIndex: number;
  /** 선분 시작 꼭짓점 번호 (legs[legIndex][vertexIndex]) */
  vertexIndex: number;
  start: GeoPoint;
  end: GeoPoint;
  /** 경로 시작부터 선분 시작까지의 거리 (m) */
  startDistance: number;
  length: number;
  /** 선분을 ROUTE_NODE_TOLERANCE_METERS만큼 넓힌 영역 */
  bounds: BoundingBox;
}

/** 경로 선형 위에 놓인 그래프 노드 한 번 (같은 노드를 두 번 지나면 두 개) */
interface RouteNodeHit {
  nodeId: string;
  point: GeoPoint;
  /** 노드를 경로에 투영한 위치의 누적 거리 (m) */
  distance: number;
  legIndex: number;
  /** 투영 위치 직전(또는 같은) 꼭짓점 번호 */
  vertexIndex: number;
  /** 노드와 경로 사이 거리 (m) */
  offset: number;
}

const toSegmentBounds = (start: GeoPoint, end: GeoPoint): BoundingBox =>
  expandBoundsByMeters(
    {
      south: Math.min(start.lat, end.lat),
      west: Math.min(start.lng, end.lng),
      north: Math.max(start.lat, end.lat),
      east: Math.max(start.lng, end.lng),
    },
    ROUTE_NODE_TOLERANCE_METERS,
  );

const isInsideBounds = (point: GeoPoint, bounds: BoundingBox): boolean =>
  point.lng >= bounds.west && point.lng <= bounds.east && point.lat >= bounds.south && point.lat <= bounds.north;

/** 구간 좌표를 경로 순서대로 선분으로 펼친다 (구간 사이 이음은 같은 경유점이라 선분이 없다) */
const listRouteSegments = (legs: readonly GeoPoint[][]): RouteSegment[] => {
  const segments: RouteSegment[] = [];
  let distance = 0;

  legs.forEach((leg, legIndex) => {
    for (let index = 1; index < leg.length; index += 1) {
      const start = leg[index - 1]!;
      const end = leg[index]!;
      const length = computeDistance(start, end);

      segments.push({
        legIndex,
        vertexIndex: index - 1,
        start,
        end,
        startDistance: distance,
        length,
        bounds: toSegmentBounds(start, end),
      });
      distance += length;
    }
  });

  return segments;
};

/** 경유점별 누적 거리 (m) — waypointDistances[k]는 구간 0..k-1 길이의 합 */
const computeWaypointDistances = (legs: readonly GeoPoint[][]): number[] => {
  const distances = [0];

  legs.forEach((leg) => {
    distances.push(distances.at(-1)! + computePathLength(leg));
  });

  return distances;
};

/** 선분이 걸치는 격자 칸 → 선분 번호 */
const groupSegmentsByCell = (segments: readonly RouteSegment[]): Map<string, number[]> => {
  const byCell = new Map<string, number[]>();

  segments.forEach((segment, index) => {
    for (const cellKey of listGridCellKeysInBounds(segment.bounds) ?? []) {
      const list = byCell.get(cellKey);

      if (list) {
        list.push(index);
      } else {
        byCell.set(cellKey, [index]);
      }
    }
  });

  return byCell;
};

/** 같은 노드의 투영 중 누적 거리가 가까운 것(이웃 선분이 함께 잡은 꼭짓점 등)은 경로에 가장 가까운 하나로 합친다 */
const mergeNodeHits = (hits: RouteNodeHit[]): RouteNodeHit[] => {
  const byNode = new Map<string, RouteNodeHit[]>();

  for (const hit of hits) {
    const list = byNode.get(hit.nodeId);

    if (list) {
      list.push(hit);
    } else {
      byNode.set(hit.nodeId, [hit]);
    }
  }

  const merged: RouteNodeHit[] = [];

  for (const list of byNode.values()) {
    list.sort((a, b) => a.distance - b.distance);

    let cluster: RouteNodeHit | null = null;
    let clusterEnd = Number.NEGATIVE_INFINITY;

    for (const hit of list) {
      if (cluster && hit.distance - clusterEnd <= 2 * ROUTE_NODE_TOLERANCE_METERS) {
        clusterEnd = hit.distance;

        if (hit.offset < cluster.offset) {
          cluster = hit;
        }

        continue;
      }

      if (cluster) {
        merged.push(cluster);
      }

      cluster = hit;
      clusterEnd = hit.distance;
    }

    if (cluster) {
      merged.push(cluster);
    }
  }

  return merged.sort((a, b) => a.distance - b.distance);
};

/**
 * 경로 선형 위(ROUTE_NODE_TOLERANCE_METERS 안)에 실제로 놓인 그래프 노드를 진행 순서(투영 누적 거리)로 나열한다.
 * 그래프 격자 칸으로 경로 주변 노드만 본다
 */
const findRouteNodeHits = (graph: TrailGraph, segments: readonly RouteSegment[]): RouteNodeHit[] => {
  const hits: RouteNodeHit[] = [];

  for (const [cellKey, segmentIndexes] of groupSegmentsByCell(segments)) {
    for (const nodeId of graph.grid.get(cellKey) ?? []) {
      const node = graph.nodes.get(nodeId);

      if (!node) {
        continue;
      }

      for (const segmentIndex of segmentIndexes) {
        const segment = segments[segmentIndex]!;

        if (!isInsideBounds(node.point, segment.bounds)) {
          continue;
        }

        const { t, foot } = projectOntoSegment(node.point, segment.start, segment.end);
        const offset = computeDistance(node.point, foot);

        if (offset > ROUTE_NODE_TOLERANCE_METERS) {
          continue;
        }

        hits.push({
          nodeId,
          point: copyPoint(node.point),
          distance: segment.startDistance + t * segment.length,
          legIndex: segment.legIndex,
          // 선분 끝에 투영되면 끝 꼭짓점 자리로 본다 (그래프로 만든 구간은 꼭짓점이 곧 노드)
          vertexIndex: t >= 1 ? segment.vertexIndex + 1 : segment.vertexIndex,
          offset,
        });
      }
    }
  }

  return mergeNodeHits(hits);
};

/** 중간 경유점 확인 지점. 같은 노드를 연속으로 찍은 경유점은 마지막 하나로 본다(머묾을 모두 남기도록) */
const collectWaypointCheckpoints = (
  graph: TrailGraph,
  waypoints: readonly EscapeWaypoint[],
  waypointDistances: readonly number[],
  total: number,
): EscapeCheckpoint[] =>
  waypoints.flatMap((waypoint, waypointIndex) => {
    const node = waypoint.nodeId ? graph.nodes.get(waypoint.nodeId) : undefined;
    const distance = waypointDistances[waypointIndex] ?? 0;
    const isEndpoint = waypointIndex === 0 || waypointIndex === waypoints.length - 1;
    const isRepeatedNext = waypoints[waypointIndex + 1]?.nodeId === waypoint.nodeId;
    // 출발·도착 자리(길이 0 구간으로 이어진 중복 경유점 포함)는 확인 지점이 아니다
    const isAtRouteEnd = distance <= ROUTE_NODE_TOLERANCE_METERS || distance >= total - ROUTE_NODE_TOLERANCE_METERS;

    if (!waypoint.nodeId || !node || isEndpoint || isRepeatedNext || isAtRouteEnd) {
      return [];
    }

    return [
      {
        nodeId: waypoint.nodeId,
        point: copyPoint(node.point),
        distance,
        waypointIndex,
        legIndex: waypointIndex,
        vertexIndex: 0,
      },
    ];
  });

/**
 * 500 m 표시마다 그 표시에 가장 가까운 경로 위 노드. 표시에서 간격의 절반보다 멀면 그 표시는 건너뛴다.
 * 가장 가까운 노드가 경유점(출발·도착 포함) 자리면 경유점 확인 지점이 맡으므로 건너뛰고, 같은 노드가 두 번 잡히지 않게 한다.
 * 경유점 자리 판정은 노드 id로 한다: 누적 거리가 50 m 안인 경유점의 nodeId와 같을 때만 (8자 경로처럼 같은 노드를 다시 지나는 자리는 거리로 가른다)
 */
const collectIntervalCheckpoints = (
  hits: readonly RouteNodeHit[],
  waypoints: readonly EscapeWaypoint[],
  waypointDistances: readonly number[],
  total: number,
): EscapeCheckpoint[] => {
  const checkpoints: EscapeCheckpoint[] = [];
  const usedHits = new Set<number>();
  const isAtWaypoint = (hit: RouteNodeHit): boolean =>
    waypoints.some(
      (waypoint, waypointIndex) =>
        waypoint.nodeId === hit.nodeId &&
        Math.abs((waypointDistances[waypointIndex] ?? 0) - hit.distance) <= WAYPOINT_NODE_MATCH_METERS,
    );
  let cursor = 0;

  if (hits.length === 0) {
    return checkpoints;
  }

  for (let mark = ESCAPE_CHECK_INTERVAL_METERS; mark < total; mark += ESCAPE_CHECK_INTERVAL_METERS) {
    while (cursor + 1 < hits.length && hits[cursor + 1]!.distance <= mark) {
      cursor += 1;
    }

    const next = hits[cursor + 1];
    const index =
      next && next.distance - mark < Math.abs(mark - hits[cursor]!.distance) ? cursor + 1 : cursor;
    const hit = hits[index]!;

    if (Math.abs(hit.distance - mark) > ESCAPE_CHECK_INTERVAL_METERS / 2 || usedHits.has(index) || isAtWaypoint(hit)) {
      continue;
    }

    usedHits.add(index);
    checkpoints.push({
      nodeId: hit.nodeId,
      point: copyPoint(hit.point),
      distance: hit.distance,
      waypointIndex: null,
      legIndex: hit.legIndex,
      vertexIndex: hit.vertexIndex,
    });
  }

  return checkpoints;
};

/**
 * 탈출로를 확인할 경로 위 지점 (F28-B): 중간 경유점 + 경로를 따라 500 m마다 그 표시에 가장 가까운 "경로 위 노드".
 * 경로 위 노드는 경로 선형에서 5 m 안에 놓인 그래프 노드다 — 그래프로 만든 구간(꼭짓점 = 노드)과
 * 불러온 계획·GPX를 그래프에 붙인 경로(20 m 리샘플 점열이라 꼭짓점이 노드가 아님)를 같은 방식으로 다룬다.
 * 누적 거리는 노드를 경로에 투영한 위치 기준. 출발·도착 지점 자신은 뺀다. 누적 거리 순
 */
export const collectEscapeCheckpoints = ({
  graph,
  waypoints,
  legs,
}: Pick<EscapeRouteInput, 'waypoints' | 'legs'> & { graph: TrailGraph }): EscapeCheckpoint[] => {
  if (legs.length === 0 || legs.length !== waypoints.length - 1) {
    return [];
  }

  const segments = listRouteSegments(legs);
  const waypointDistances = computeWaypointDistances(legs);
  const total = waypointDistances.at(-1) ?? 0;
  const hits = findRouteNodeHits(graph, segments);

  return [
    ...collectWaypointCheckpoints(graph, waypoints, waypointDistances, total),
    ...collectIntervalCheckpoints(hits, waypoints, waypointDistances, total),
  ].sort((a, b) => a.distance - b.distance);
};

/** 확인 지점들을 둘러싼 영역 */
const toCheckpointBounds = (checkpoints: readonly EscapeCheckpoint[]): BoundingBox => {
  const bounds: BoundingBox = {
    south: Number.POSITIVE_INFINITY,
    west: Number.POSITIVE_INFINITY,
    north: Number.NEGATIVE_INFINITY,
    east: Number.NEGATIVE_INFINITY,
  };

  for (const { point } of checkpoints) {
    bounds.south = Math.min(bounds.south, point.lat);
    bounds.west = Math.min(bounds.west, point.lng);
    bounds.north = Math.max(bounds.north, point.lat);
    bounds.east = Math.max(bounds.east, point.lng);
  }

  return bounds;
};

/**
 * 등산로 끝 중 확인 지점들에 가까운 순으로 maxCount개 (고도를 구할 대상, F28-C).
 * 확인 지점 영역 + TRAIL_END_SAMPLE_RADIUS_METERS 안만 격자 칸으로 먼저 거른다
 */
export const selectTrailEndSampleIds = (
  graph: TrailGraph,
  trailEndNodeIds: readonly string[],
  checkpoints: readonly EscapeCheckpoint[],
  maxCount: number,
): string[] => {
  if (checkpoints.length === 0 || maxCount <= 0 || trailEndNodeIds.length === 0) {
    return [];
  }

  const trailEnds = new Set(trailEndNodeIds);
  const nearby = listNodeIdsInBounds(
    graph,
    expandBoundsByMeters(toCheckpointBounds(checkpoints), TRAIL_END_SAMPLE_RADIUS_METERS),
  ).filter((nodeId) => trailEnds.has(nodeId));

  return nearby
    .map((nodeId) => {
      const { point } = graph.nodes.get(nodeId)!;
      let distance = Number.POSITIVE_INFINITY;

      for (const checkpoint of checkpoints) {
        distance = Math.min(distance, computeDistance(point, checkpoint.point));
      }

      return { nodeId, distance };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, Math.floor(maxCount))
    .map((entry) => entry.nodeId);
};

interface NearestExitSearch {
  distances: Map<string, number>;
  /** 노드 → 하산 지점 쪽으로 한 걸음 다음 노드 */
  nextTowardExit: Map<string, string>;
  /** 노드 → 가장 가까운 하산 지점 (후보 번호) */
  exitOf: Map<string, number>;
}

/** 후보 전체를 출발점으로 한 다중 출발 다익스트라 — 확인 지점 노드가 모두 정해지면 멈춘다 */
const searchNearestExits = (
  graph: TrailGraph,
  candidates: readonly ExitCandidate[],
  targets: ReadonlySet<string>,
): NearestExitSearch => {
  const distances = new Map<string, number>();
  const nextTowardExit = new Map<string, string>();
  const exitOf = new Map<string, number>();
  const settled = new Set<string>();
  const heap = new MinHeap<string>();
  let remainingTargets = targets.size;

  candidates.forEach((candidate, index) => {
    if (graph.nodes.has(candidate.nodeId) && !distances.has(candidate.nodeId)) {
      distances.set(candidate.nodeId, 0);
      exitOf.set(candidate.nodeId, index);
      heap.push(candidate.nodeId, 0);
    }
  });

  while (heap.size > 0 && remainingTargets > 0) {
    const { value: nodeId, priority } = heap.pop()!;

    if (settled.has(nodeId) || priority > (distances.get(nodeId) ?? Number.POSITIVE_INFINITY)) {
      continue;
    }

    settled.add(nodeId);

    if (targets.has(nodeId)) {
      remainingTargets -= 1;
    }

    for (const [neighborId, weight] of graph.nodes.get(nodeId)!.neighbors) {
      const tentative = priority + weight;

      if (!settled.has(neighborId) && tentative < (distances.get(neighborId) ?? Number.POSITIVE_INFINITY)) {
        distances.set(neighborId, tentative);
        nextTowardExit.set(neighborId, nodeId);
        exitOf.set(neighborId, exitOf.get(nodeId)!);
        heap.push(neighborId, tentative);
      }
    }
  }

  return { distances, nextTowardExit, exitOf };
};

/** 확인 지점 노드 → 하산 지점 노드 좌표열 */
const tracePath = (graph: TrailGraph, nextTowardExit: Map<string, string>, fromId: string): GeoPoint[] => {
  const path: GeoPoint[] = [];
  let currentId: string | undefined = fromId;

  while (currentId !== undefined) {
    path.push(copyPoint(graph.nodes.get(currentId)!.point));
    currentId = nextTowardExit.get(currentId);
  }

  return path;
};

/**
 * 확인 지점마다 그래프 최단 거리로 가장 가까운 하산 지점과 그 경로를 구한다 (F28-B).
 * 탈출 거리가 가장 긴 확인 지점 하나를 isFarthest로 표시하고, 닿지 못하는 지점(후보가 하나도 없을 때 포함)은
 * 하산 지점 없음(exit null)으로 남긴다. 탈출 거리 0인 확인 지점(그 자리가 곧 하산 지점 — 8자 경로가 출발 지점을 다시 지날 때 등)은 뺀다.
 * 그래프가 없거나 그래프 밖 경로면 빈 결과
 */
export const findEscapeRoutes = ({ graph, waypoints, legs, candidates }: EscapeRouteInput): EscapeRoute[] => {
  if (!graph || !isRouteOnGraph(graph, waypoints)) {
    return [];
  }

  const checkpoints = collectEscapeCheckpoints({ graph, waypoints, legs });
  const search = searchNearestExits(graph, candidates, new Set(checkpoints.map((checkpoint) => checkpoint.nodeId)));
  const routes: EscapeRoute[] = checkpoints.flatMap((checkpoint): EscapeRoute[] => {
    const distance = search.distances.get(checkpoint.nodeId);
    const exitIndex = search.exitOf.get(checkpoint.nodeId);
    const exit = exitIndex === undefined ? undefined : candidates[exitIndex];

    if (distance === undefined || !exit) {
      return [{ checkpoint, exit: null, path: [], distance: null, isFarthest: false }];
    }

    if (distance === 0) {
      return [];
    }

    return [
      {
        checkpoint,
        exit: { ...exit, point: copyPoint(exit.point) },
        path: tracePath(graph, search.nextTowardExit, checkpoint.nodeId),
        distance,
        isFarthest: false,
      },
    ];
  });

  let farthestIndex = -1;

  routes.forEach((route, index) => {
    if (route.distance !== null && route.distance > (routes[farthestIndex]?.distance ?? -1)) {
      farthestIndex = index;
    }
  });

  return routes.map((route, index) => (index === farthestIndex ? { ...route, isFarthest: true } : route));
};

/** 확인 지점 식별 키 (선택 유지·표 행 키) */
export const toEscapeCheckpointKey = (checkpoint: EscapeCheckpoint): string =>
  `${checkpoint.legIndex}:${checkpoint.vertexIndex}:${checkpoint.nodeId}`;

export interface EscapeGeometryInput {
  waypoints: readonly EscapeWaypoint[];
  legs: readonly GeoPoint[][];
  /** 경유점 자리 배열 — 머묾(F27)·숙박(F30). 경유점 수와 길이가 다르면 모자란 자리는 0·null */
  slots: TimetableWaypointSlots;
  route: EscapeRoute;
}

export interface EscapeGeometry {
  waypoints: EscapeWaypoint[];
  legs: GeoPoint[][];
  slots: TimetableWaypointSlots;
}

interface KeptGeometry {
  waypoints: EscapeWaypoint[];
  legs: GeoPoint[][];
  /** 남긴 원래 경유점 수 (그 뒤에 넣은 경유점의 머묾은 0·숙박 아님) */
  originalCount: number;
  /** 탈출 구간이 시작할 좌표 (마지막 경유점 좌표) */
  joinPoint: GeoPoint;
}

const isSamePoint = (a: GeoPoint, b: GeoPoint): boolean => a.lng === b.lng && a.lat === b.lat;

/** 경유점 확인 지점: 그 경유점까지 남긴다 */
const keepUntilWaypoint = (
  waypoints: readonly EscapeWaypoint[],
  legs: readonly GeoPoint[][],
  checkpoint: EscapeCheckpoint,
): KeptGeometry | null => {
  const index = checkpoint.waypointIndex!;
  const waypoint = waypoints[index];

  if (!waypoint || waypoint.nodeId !== checkpoint.nodeId) {
    return null;
  }

  return {
    waypoints: waypoints.slice(0, index + 1),
    legs: legs.slice(0, index).map((leg) => leg.map(copyPoint)),
    originalCount: index + 1,
    joinPoint: copyPoint(waypoint.point),
  };
};

/**
 * 경로 중간 확인 지점: 노드를 경로에 투영한 자리에서 구간을 자르고 구간 끝을 노드 좌표로 맞춘 뒤 그 자리에 경유점을 넣는다.
 * 투영 자리 직전 꼭짓점이 노드에서 5 m 안이면 노드 좌표로 바꿔 되돌아가는 꼬리가 생기지 않게 한다
 */
const keepUntilRoutePoint = (
  waypoints: readonly EscapeWaypoint[],
  legs: readonly GeoPoint[][],
  checkpoint: EscapeCheckpoint,
): KeptGeometry | null => {
  const leg = legs[checkpoint.legIndex];
  const { vertexIndex } = checkpoint;

  if (!leg || vertexIndex < 0 || vertexIndex >= leg.length - 1) {
    return null;
  }

  const offset = computeDistanceToSegment(checkpoint.point, leg[vertexIndex]!, leg[vertexIndex + 1]!);

  if (offset > ROUTE_NODE_TOLERANCE_METERS) {
    return null;
  }

  const head = leg.slice(0, vertexIndex + 1).map(copyPoint);
  const nodePoint = copyPoint(checkpoint.point);

  if (head.length > 1 && computeDistance(head.at(-1)!, nodePoint) <= ROUTE_NODE_TOLERANCE_METERS) {
    head[head.length - 1] = nodePoint;
  } else {
    head.push(nodePoint);
  }

  return {
    waypoints: [...waypoints.slice(0, checkpoint.legIndex + 1), { nodeId: checkpoint.nodeId, point: nodePoint }],
    legs: [...legs.slice(0, checkpoint.legIndex).map((piece) => piece.map(copyPoint)), head],
    originalCount: checkpoint.legIndex + 1,
    joinPoint: nodePoint,
  };
};

/**
 * "여기서 하산하는 경로로 바꾸기" (F28-D): 현재 경로를 확인 지점까지만 남기고 탈출 경로를 이어 붙인 형상.
 * 확인 지점이 경유점이 아니면 그 자리에 경유점을 넣는다. 머묾·숙박 배열은 잘린 경유점 값을 버리고 새 경유점은 0·숙박 아님.
 * 결과는 구간 수 = 경유점 수 − 1이고 각 구간의 끝은 다음 경유점 좌표다.
 * 하산 지점이 없거나 구간 위치가 지금 경로와 맞지 않으면 null
 */
export const buildEscapeGeometry = ({ waypoints, legs, slots, route }: EscapeGeometryInput): EscapeGeometry | null => {
  const { checkpoint, exit, path } = route;

  if (!exit || path.length === 0 || legs.length !== waypoints.length - 1) {
    return null;
  }

  const kept =
    checkpoint.waypointIndex === null
      ? keepUntilRoutePoint(waypoints, legs, checkpoint)
      : keepUntilWaypoint(waypoints, legs, checkpoint);

  if (!kept) {
    return null;
  }

  const keptSlots = appendWaypointSlots(slots, kept.originalCount, kept.waypoints.length - kept.originalCount);

  // 확인 지점이 곧 하산 지점이면 거기서 끝낸다
  if (path.length < 2 || exit.nodeId === checkpoint.nodeId) {
    return { waypoints: kept.waypoints, legs: kept.legs, slots: keptSlots };
  }

  const escapeLeg = path.map(copyPoint);

  // 그래프에 다시 붙인 경유점은 좌표가 노드와 조금 다를 수 있다 — 탈출 구간을 경유점 좌표에서 시작한다
  if (!isSamePoint(escapeLeg[0]!, kept.joinPoint)) {
    escapeLeg.unshift(kept.joinPoint);
  }

  return {
    waypoints: [...kept.waypoints, { nodeId: exit.nodeId, point: copyPoint(escapeLeg.at(-1)!) }],
    legs: [...kept.legs, escapeLeg],
    slots: appendWaypointSlots(keptSlots, kept.waypoints.length, 1),
  };
};
