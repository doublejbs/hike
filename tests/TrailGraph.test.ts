import { describe, expect, it } from 'vitest';
import { buildTrailGraph, findNearestNode, findShortestPath } from '@shared/domain/route/TrailGraph';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';

const makeTrail = (id: string, nodes: Array<[string, number, number]>): Trail => ({
  id,
  kind: TrailKind.PATH,
  nodeIds: nodes.map(([nodeId]) => nodeId),
  points: nodes.map(([, lng, lat]) => ({ lng, lat })),
});

//  a --- b --- c
//        |     |
//        d --- e        f --- g (분리된 길)
// b-c-e 는 직선(짧음), b-d-e 는 d가 멀리 돌아가는 길
const TRAILS: Trail[] = [
  makeTrail('way/1', [
    ['a', 127.0, 37.0],
    ['b', 127.001, 37.0],
    ['c', 127.002, 37.0],
  ]),
  makeTrail('way/2', [
    ['c', 127.002, 37.0],
    ['e', 127.002, 36.999],
  ]),
  makeTrail('way/3', [
    ['b', 127.001, 37.0],
    ['d', 126.99, 36.99],
    ['e', 127.002, 36.999],
  ]),
  makeTrail('way/4', [
    ['f', 127.1, 37.1],
    ['g', 127.101, 37.1],
  ]),
];

describe('TrailGraph', () => {
  it('공유 노드로 길을 연결한 그래프를 만든다', () => {
    const graph = buildTrailGraph(TRAILS);

    expect(graph.nodes.size).toBe(7);
    expect(graph.nodes.get('b')?.point).toEqual({ lng: 127.001, lat: 37.0 });
  });

  it('최단 경로를 좌표 배열로 돌려준다', () => {
    const graph = buildTrailGraph(TRAILS);

    expect(findShortestPath(graph, 'a', 'e')).toEqual([
      { lng: 127.0, lat: 37.0 },
      { lng: 127.001, lat: 37.0 },
      { lng: 127.002, lat: 37.0 },
      { lng: 127.002, lat: 36.999 },
    ]);
  });

  it('양방향으로 탐색한다', () => {
    const graph = buildTrailGraph(TRAILS);
    const forward = findShortestPath(graph, 'a', 'e');
    const backward = findShortestPath(graph, 'e', 'a');

    expect(backward).toEqual([...(forward ?? [])].reverse());
  });

  it('출발과 도착이 같으면 한 점짜리 경로다', () => {
    const graph = buildTrailGraph(TRAILS);

    expect(findShortestPath(graph, 'b', 'b')).toEqual([{ lng: 127.001, lat: 37.0 }]);
  });

  it('연결되지 않았거나 없는 노드면 null이다', () => {
    const graph = buildTrailGraph(TRAILS);

    expect(findShortestPath(graph, 'a', 'g')).toBeNull();
    expect(findShortestPath(graph, 'a', 'zzz')).toBeNull();
  });

  it('반경 안에서 가장 가까운 노드를 찾는다', () => {
    const graph = buildTrailGraph(TRAILS);
    const nearest = findNearestNode(graph, { lng: 127.0011, lat: 37.00005 }, 150);

    expect(nearest?.nodeId).toBe('b');
    expect(nearest?.point).toEqual({ lng: 127.001, lat: 37.0 });
    expect(nearest?.distance).toBeGreaterThan(0);
    expect(nearest?.distance).toBeLessThan(20);
  });

  it('반경 밖이면 null이다', () => {
    const graph = buildTrailGraph(TRAILS);

    expect(findNearestNode(graph, { lng: 127.05, lat: 37.05 }, 150)).toBeNull();
    expect(findNearestNode(buildTrailGraph([]), { lng: 127, lat: 37 }, 150)).toBeNull();
  });
});
