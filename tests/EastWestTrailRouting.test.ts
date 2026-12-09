import { afterEach, describe, expect, it } from 'vitest';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import {
  EAST_WEST_TRAIL_LINK_METERS,
  buildEastWestTrailRoutingTrails,
} from '@shared/domain/eastwesttrail/EastWestTrailRouting';
import { computePathLength } from '@shared/domain/geo/GeoMath';
import { addLinkedTrails, buildTrailGraph, findNearestNode, findShortestPath } from '@shared/domain/route/TrailGraph';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { LoadState } from '@renderer/model/LoadState';
import { buildRoutingGraph, refreshRoutingGraph } from '@renderer/service/RoutingGraph';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { useExploreStore } from '@renderer/state/ExploreStore';

const createSection = (number: number, path: Array<[number, number]>): EastWestTrailSection => ({
  number,
  via: ['시작', '끝'],
  officialKm: 1,
  regions: ['태안군'],
  lengthKm: 1,
  path,
});

// 4구간 끝점과 5구간 시작점이 같다. 위도 0.0001° ≈ 11 m
const SECTIONS = [
  createSection(4, [
    [126.3, 36.7],
    [126.301, 36.7],
    [126.302, 36.7],
  ]),
  createSection(5, [
    [126.302, 36.7],
    [126.303, 36.7],
  ]),
];

// 등산로 way/1: 동서트레일 둘째 점에서 약 11 m 떨어진 n1에서 북쪽으로 올라간다
const TRAILS: Trail[] = [
  {
    id: 'way/1',
    kind: TrailKind.PATH,
    nodeIds: ['n1', 'n2'],
    points: [
      { lng: 126.301, lat: 36.7001 },
      { lng: 126.301, lat: 36.702 },
    ],
  },
];

const findNodeId = (graph: ReturnType<typeof buildTrailGraph>, lng: number, lat: number): string =>
  findNearestNode(graph, { lng, lat }, 1)!.nodeId;

describe('동서트레일 경로 작성 그래프', () => {
  afterEach(() => {
    useEastWestTrailStore.getState().setSections([], LoadState.IDLE);
    useExploreStore.getState().resetExplore();
  });

  it('구간마다 길 하나 — 좌표가 같은 끝점·시작점은 같은 노드', () => {
    const [fourth, fifth] = buildEastWestTrailRoutingTrails(SECTIONS);

    expect(fourth?.nodeIds).toHaveLength(3);
    expect(fourth?.nodeIds.at(-1)).toBe(fifth?.nodeIds[0]);
    expect(fourth?.points[0]).toEqual({ lng: 126.3, lat: 36.7 });
  });

  it('동서트레일 선을 따라 구간을 넘어 경로를 찾는다', () => {
    const graph = buildTrailGraph([]);

    addLinkedTrails(graph, buildEastWestTrailRoutingTrails(SECTIONS), EAST_WEST_TRAIL_LINK_METERS);

    const path = findShortestPath(graph, findNodeId(graph, 126.3, 36.7), findNodeId(graph, 126.303, 36.7));

    expect(path).toHaveLength(4);
  });

  it('30 m 안의 등산로 노드와 이어져 등산로에서 동서트레일로 넘어간다', () => {
    const graph = buildTrailGraph(TRAILS);

    addLinkedTrails(graph, buildEastWestTrailRoutingTrails(SECTIONS), EAST_WEST_TRAIL_LINK_METERS);

    const path = findShortestPath(graph, 'n2', findNodeId(graph, 126.303, 36.7));

    expect(path?.[0]).toEqual({ lng: 126.301, lat: 36.702 });
    expect(path?.at(-1)).toEqual({ lng: 126.303, lat: 36.7 });
    expect(computePathLength(path ?? [])).toBeGreaterThan(300);
  });

  it('30 m보다 먼 등산로와는 잇지 않는다', () => {
    const far: Trail[] = [{ ...TRAILS[0]!, points: [{ lng: 126.301, lat: 36.701 }, TRAILS[0]!.points[1]!] }];
    const graph = buildTrailGraph(far);

    addLinkedTrails(graph, buildEastWestTrailRoutingTrails(SECTIONS), EAST_WEST_TRAIL_LINK_METERS);

    expect(findShortestPath(graph, 'n2', findNodeId(graph, 126.303, 36.7))).toBeNull();
  });

  it('동서트레일을 불러오기 전에는 등산로만, 불러온 뒤에는 그래프를 다시 만든다', () => {
    const network = { bounds: { south: 36, west: 126, north: 37, east: 127 }, trails: TRAILS, pois: [], fetchedAt: '' };

    expect(buildRoutingGraph(TRAILS).nodes.size).toBe(2);

    useExploreStore.getState().setNetwork(network, buildRoutingGraph(TRAILS), LoadState.READY);
    useEastWestTrailStore.getState().setSections(SECTIONS, LoadState.READY);
    refreshRoutingGraph();

    expect(useExploreStore.getState().graph?.nodes.size).toBe(6);
  });
});
