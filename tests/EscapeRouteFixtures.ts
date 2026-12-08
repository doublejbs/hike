import type { ExitCandidate } from '@shared/model/EscapeRoute';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { resamplePath } from '@shared/domain/geo/GeoMath';
import type { EscapeWaypoint } from '@shared/domain/route/EscapeRoute';
import { collectExitCandidates, listTrailEndNodeIds } from '@shared/domain/route/EscapeRoute';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { buildTrailGraph, findShortestPath } from '@shared/domain/route/TrailGraph';

/** 탈출로 분석(F28) 테스트 공용 등산로 */

/** 위도 0.001° ≈ 111.195 m (하버사인, 지구 반지름 6,371,008.8 m) */
export const NODE_SPACING_METERS = 111.195;

const BASE_LNG = 127.05;
const BASE_LAT = 37.6;

const mainPoint = (index: number): GeoPoint => ({ lng: BASE_LNG, lat: BASE_LAT + index * 0.001 });

/** 촘촘한 등산로 노드 간격 (위도 0.0004° ≈ 44.5 m) */
export const DENSE_NODE_SPACING_METERS = 44.478;

const densePoint = (index: number): GeoPoint => ({ lng: BASE_LNG + 0.05, lat: BASE_LAT + index * 0.0004 });

const sidePoint = (index: number): GeoPoint => ({ lng: BASE_LNG + index * 0.001, lat: BASE_LAT + 0.01 });

const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

/** 북쪽으로 이어지는 주 등산로 m0 → m20 (노드 간격 약 111 m, 전체 약 2.22 km) */
export const MAIN_TRAIL: Trail = {
  id: 'way/main',
  kind: TrailKind.PATH,
  name: '주능선길',
  points: range(21).map(mainPoint),
  nodeIds: range(21).map((index) => `m${index}`),
};

/** m10에서 동쪽으로 갈라져 s3에서 끝나는 샛길 (노드 간격 약 88 m) */
export const SIDE_TRAIL: Trail = {
  id: 'way/side',
  kind: TrailKind.PATH,
  points: range(4).map(sidePoint),
  nodeIds: ['m10', 's1', 's2', 's3'],
};

/** 다른 등산로와 이어지지 않는 길 (멀리 떨어져 있다) */
export const ISOLATED_TRAIL: Trail = {
  id: 'way/isolated',
  kind: TrailKind.PATH,
  points: [
    { lng: 127.2, lat: 37.7 },
    { lng: 127.2, lat: 37.701 },
  ],
  nodeIds: ['i0', 'i1'],
};

export const TRAILS: Trail[] = [MAIN_TRAIL, SIDE_TRAIL, ISOLATED_TRAIL];

/** 촘촘한 주 등산로 d0 → d50 (노드 간격 약 44.5 m, 전체 약 2.22 km) + d25에서 동쪽으로 갈라지는 샛길 끝 e3 */
export const DENSE_TRAILS: Trail[] = [
  {
    id: 'way/dense',
    kind: TrailKind.PATH,
    points: range(51).map(densePoint),
    nodeIds: range(51).map((index) => `d${index}`),
  },
  {
    id: 'way/dense-side',
    kind: TrailKind.PATH,
    points: range(4).map((index) => ({ lng: densePoint(25).lng + index * 0.001, lat: densePoint(25).lat })),
    nodeIds: ['d25', 'e1', 'e2', 'e3'],
  },
];

export const createDenseGraph = (): TrailGraph => buildTrailGraph(DENSE_TRAILS);

export const createGraph = (): TrailGraph => buildTrailGraph(TRAILS);

export const nodePoint = (graph: TrailGraph, nodeId: string): GeoPoint => {
  const node = graph.nodes.get(nodeId);

  if (!node) {
    throw new Error(`노드 없음: ${nodeId}`);
  }

  return { lng: node.point.lng, lat: node.point.lat };
};

export interface FixtureRoute {
  waypoints: Array<{ nodeId: string; point: GeoPoint }>;
  legs: GeoPoint[][];
}

/** nodeIds를 경유점으로 삼아 최단 경로로 이은 경로 */
export const createRoute = (graph: TrailGraph, nodeIds: string[]): FixtureRoute => {
  const waypoints = nodeIds.map((nodeId) => ({ nodeId, point: nodePoint(graph, nodeId) }));
  const legs = nodeIds.slice(1).map((nodeId, index) => {
    const leg = findShortestPath(graph, nodeIds[index]!, nodeId);

    if (!leg) {
      throw new Error(`연결되지 않음: ${nodeIds[index]} → ${nodeId}`);
    }

    return leg;
  });

  return { waypoints, legs };
};

/** 저장 계획·GPX를 그래프에 다시 붙인 경로 흉내: 구간을 20 m로 리샘플하고 모든 점을 동쪽으로 shiftMeters 옮긴다 (꼭짓점이 노드가 아님) */
export const createResampledRoute = (graph: TrailGraph, nodeIds: string[], shiftMeters = 2): FixtureRoute => {
  const route = createRoute(graph, nodeIds);
  const legs = route.legs.map((leg) => resamplePath(leg, 20).map((point) => offsetEast(point, shiftMeters)));
  const waypoints = route.waypoints.map((waypoint, index) => ({
    nodeId: waypoint.nodeId,
    point: index === 0 ? legs[0]![0]! : legs[index - 1]!.at(-1)!,
  }));

  return { waypoints, legs };
};

export const parkingPoi = (id: string, point: GeoPoint, name?: string): Poi => ({
  id,
  kind: PoiKind.PARKING,
  point,
  ...(name === undefined ? {} : { name }),
});

/** 기준점에서 동쪽으로 eastMeters만큼 떨어진 점 (짧은 거리 근사) */
export const offsetEast = (point: GeoPoint, eastMeters: number): GeoPoint => ({
  lng: point.lng + eastMeters / (NODE_SPACING_METERS * 1000 * Math.cos((point.lat * Math.PI) / 180)),
  lat: point.lat,
});

/** 경로 고도가 모두 300 m인 경우의 하산 지점 후보 (출발·도착 지점 + 고도를 준 등산로 끝) */
export const collectFlatCandidates = (
  graph: TrailGraph,
  waypoints: readonly EscapeWaypoint[],
  elevations: Record<string, number> = { s3: 300 },
): ExitCandidate[] =>
  collectExitCandidates({
    graph,
    pois: [],
    waypoints,
    trailEndNodeIds: listTrailEndNodeIds(graph),
    nodeElevations: new Map(Object.entries(elevations)),
    routeElevations: { min: 300, start: 300, end: 300 },
  });
