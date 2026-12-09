import type { BoundingBox } from '../../model/BoundingBox';
import type { GeoPoint } from '../../model/GeoPoint';
import type { Trail } from '../../model/Trail';
import { computeDistance } from '../geo/GeoMath';
import { MinHeap } from './MinHeap';

/** 공간 격자 한 칸의 크기 (도) */
const GRID_CELL_DEGREES = 0.01;

/** 격자 탐색 칸 수가 이보다 많으면 선형 탐색으로 대체한다 */
const MAX_GRID_CELLS_TO_SCAN = 2500;

const METERS_PER_DEGREE_LAT = 111_320;

interface TrailGraphNode {
  point: GeoPoint;
  /** 이웃 노드 id → 구간 거리 (m). 양방향 */
  neighbors: Map<string, number>;
}

export interface TrailGraph {
  /** OSM node id → 노드 */
  nodes: Map<string, TrailGraphNode>;
  /** `${cellX}:${cellY}` → 해당 칸의 노드 id 목록 */
  grid: Map<string, string[]>;
}

interface NearestNode {
  nodeId: string;
  point: GeoPoint;
  /** 질의 좌표로부터의 거리 (m) */
  distance: number;
}

const toCellIndex = (degrees: number): number => Math.floor(degrees / GRID_CELL_DEGREES);

const toCellKey = (cellX: number, cellY: number): string => `${cellX}:${cellY}`;

const addEdge = (graph: TrailGraph, fromId: string, toId: string, distance: number): void => {
  const node = graph.nodes.get(fromId);

  if (!node) {
    return;
  }

  const existing = node.neighbors.get(toId);

  if (existing === undefined || distance < existing) {
    node.neighbors.set(toId, distance);
  }
};

const addTrail = (graph: TrailGraph, trail: Trail): void => {
  const count = Math.min(trail.points.length, trail.nodeIds.length);

  for (let i = 0; i < count; i += 1) {
    const nodeId = trail.nodeIds[i]!;
    const point = trail.points[i]!;

    if (!graph.nodes.has(nodeId)) {
      graph.nodes.set(nodeId, { point: { lng: point.lng, lat: point.lat }, neighbors: new Map() });

      const cellKey = toCellKey(toCellIndex(point.lng), toCellIndex(point.lat));
      const cell = graph.grid.get(cellKey);

      if (cell) {
        cell.push(nodeId);
      } else {
        graph.grid.set(cellKey, [nodeId]);
      }
    }

    if (i > 0) {
      const previousId = trail.nodeIds[i - 1]!;

      if (previousId !== nodeId) {
        const distance = computeDistance(trail.points[i - 1]!, point);

        addEdge(graph, previousId, nodeId, distance);
        addEdge(graph, nodeId, previousId, distance);
      }
    }
  }
};

/** 공유 OSM 노드를 교차점으로 삼아 등산로 그래프를 만든다 */
export const buildTrailGraph = (trails: Trail[]): TrailGraph => {
  const graph: TrailGraph = { nodes: new Map(), grid: new Map() };

  for (const trail of trails) {
    addTrail(graph, trail);
  }

  return graph;
};

const collectCandidateIds = (graph: TrailGraph, point: GeoPoint, maxMeters: number): Iterable<string> => {
  const cosLat = Math.max(0.01, Math.cos((point.lat * Math.PI) / 180));
  const latSpan = maxMeters / METERS_PER_DEGREE_LAT;
  const lngSpan = maxMeters / (METERS_PER_DEGREE_LAT * cosLat);
  const minX = toCellIndex(point.lng - lngSpan);
  const maxX = toCellIndex(point.lng + lngSpan);
  const minY = toCellIndex(point.lat - latSpan);
  const maxY = toCellIndex(point.lat + latSpan);
  const cellCount = (maxX - minX + 1) * (maxY - minY + 1);

  if (!Number.isFinite(cellCount) || cellCount > MAX_GRID_CELLS_TO_SCAN) {
    return graph.nodes.keys();
  }

  const ids: string[] = [];

  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      const cell = graph.grid.get(toCellKey(x, y));

      if (cell) {
        ids.push(...cell);
      }
    }
  }

  return ids;
};

/** 영역(경위도)을 덮는 격자 칸 키 목록. 칸이 너무 많으면 null (호출자가 다른 방법을 쓴다) */
export const listGridCellKeysInBounds = (bounds: BoundingBox): string[] | null => {
  const minX = toCellIndex(bounds.west);
  const maxX = toCellIndex(bounds.east);
  const minY = toCellIndex(bounds.south);
  const maxY = toCellIndex(bounds.north);
  const cellCount = (maxX - minX + 1) * (maxY - minY + 1);

  if (!Number.isFinite(cellCount) || cellCount <= 0 || cellCount > MAX_GRID_CELLS_TO_SCAN) {
    return null;
  }

  const keys: string[] = [];

  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      keys.push(toCellKey(x, y));
    }
  }

  return keys;
};

/** 영역 안의 노드 id (격자 칸으로 먼저 거른다 — 칸이 너무 많을 때만 전체 노드를 본다) */
export const listNodeIdsInBounds = (graph: TrailGraph, bounds: BoundingBox): string[] => {
  const isInside = (point: GeoPoint): boolean =>
    point.lng >= bounds.west && point.lng <= bounds.east && point.lat >= bounds.south && point.lat <= bounds.north;
  const cellKeys = listGridCellKeysInBounds(bounds);
  const ids: string[] = [];

  if (!cellKeys) {
    for (const [nodeId, node] of graph.nodes) {
      if (isInside(node.point)) {
        ids.push(nodeId);
      }
    }

    return ids;
  }

  for (const cellKey of cellKeys) {
    for (const nodeId of graph.grid.get(cellKey) ?? []) {
      const node = graph.nodes.get(nodeId);

      if (node && isInside(node.point)) {
        ids.push(nodeId);
      }
    }
  }

  return ids;
};

/** 영역을 사방으로 meters만큼 넓힌다 (짧은 거리 근사 — 극에 가까운 쪽 위도로 경도 폭을 넉넉히 잡는다) */
export const expandBoundsByMeters = (bounds: BoundingBox, meters: number): BoundingBox => {
  const polarLat = Math.max(Math.abs(bounds.south), Math.abs(bounds.north));
  const cosLat = Math.max(0.01, Math.cos((polarLat * Math.PI) / 180));
  const latSpan = meters / METERS_PER_DEGREE_LAT;
  const lngSpan = meters / (METERS_PER_DEGREE_LAT * cosLat);

  return {
    south: bounds.south - latSpan,
    west: bounds.west - lngSpan,
    north: bounds.north + latSpan,
    east: bounds.east + lngSpan,
  };
};

/** maxMeters 반경 안에서 가장 가까운 노드를 찾는다. 없으면 null */
export const findNearestNode = (graph: TrailGraph, point: GeoPoint, maxMeters: number): NearestNode | null => {
  let best: NearestNode | null = null;

  for (const nodeId of collectCandidateIds(graph, point, maxMeters)) {
    const node = graph.nodes.get(nodeId);

    if (!node) {
      continue;
    }

    const distance = computeDistance(point, node.point);

    if (distance <= maxMeters && (best === null || distance < best.distance)) {
      best = { nodeId, point: { lng: node.point.lng, lat: node.point.lat }, distance };
    }
  }

  return best;
};

const rebuildPath = (graph: TrailGraph, cameFrom: Map<string, string>, goalId: string): GeoPoint[] => {
  const path: GeoPoint[] = [];
  let currentId: string | undefined = goalId;

  while (currentId !== undefined) {
    const node = graph.nodes.get(currentId);

    if (node) {
      path.push({ lng: node.point.lng, lat: node.point.lat });
    }

    currentId = cameFrom.get(currentId);
  }

  return path.reverse();
};

/** A*(하버사인 휴리스틱)로 두 노드 사이 최단 경로 좌표를 찾는다. 연결되지 않으면 null */
export const findShortestPath = (graph: TrailGraph, fromId: string, toId: string): GeoPoint[] | null => {
  const start = graph.nodes.get(fromId);
  const goal = graph.nodes.get(toId);

  if (!start || !goal) {
    return null;
  }

  if (fromId === toId) {
    return [{ lng: start.point.lng, lat: start.point.lat }];
  }

  const gScore = new Map<string, number>([[fromId, 0]]);
  const cameFrom = new Map<string, string>();
  const closed = new Set<string>();
  const open = new MinHeap<string>();

  open.push(fromId, computeDistance(start.point, goal.point));

  while (open.size > 0) {
    const entry = open.pop()!;
    const currentId = entry.value;

    if (currentId === toId) {
      return rebuildPath(graph, cameFrom, toId);
    }

    if (closed.has(currentId)) {
      continue;
    }

    closed.add(currentId);

    const current = graph.nodes.get(currentId)!;
    const currentScore = gScore.get(currentId) ?? Number.POSITIVE_INFINITY;

    for (const [neighborId, weight] of current.neighbors) {
      if (closed.has(neighborId)) {
        continue;
      }

      const tentative = currentScore + weight;
      const known = gScore.get(neighborId);

      if (known === undefined || tentative < known) {
        const neighbor = graph.nodes.get(neighborId)!;

        gScore.set(neighborId, tentative);
        cameFrom.set(neighborId, currentId);
        open.push(neighborId, tentative + computeDistance(neighbor.point, goal.point));
      }
    }
  }

  return null;
};

/**
 * 노드를 공유하지 않는 다른 출처의 길(동서트레일 등)을 그래프에 더한다 (그래프를 직접 바꾼다).
 * 더하는 길의 점마다 linkMeters 안에서 가장 가까운 기존 노드와 이어, 기존 등산로와 오갈 수 있게 한다
 */
export const addLinkedTrails = (graph: TrailGraph, trails: Trail[], linkMeters: number): void => {
  const links: Array<{ nodeId: string; targetId: string; distance: number }> = [];
  const seen = new Set<string>();

  for (const trail of trails) {
    const count = Math.min(trail.points.length, trail.nodeIds.length);

    for (let i = 0; i < count; i += 1) {
      const nodeId = trail.nodeIds[i]!;

      if (seen.has(nodeId) || graph.nodes.has(nodeId)) {
        continue;
      }

      seen.add(nodeId);

      // 기존 노드만 대상으로 삼도록, 길을 더하기 전에 이을 곳을 먼저 찾는다
      const nearest = findNearestNode(graph, trail.points[i]!, linkMeters);

      if (nearest) {
        links.push({ nodeId, targetId: nearest.nodeId, distance: nearest.distance });
      }
    }
  }

  for (const trail of trails) {
    addTrail(graph, trail);
  }

  for (const link of links) {
    addEdge(graph, link.nodeId, link.targetId, link.distance);
    addEdge(graph, link.targetId, link.nodeId, link.distance);
  }
};
