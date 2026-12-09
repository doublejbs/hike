import { describe, expect, it } from 'vitest';
import { ExitKind } from '@shared/model/ExitKind';
import type { ExitCandidate } from '@shared/model/EscapeRoute';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { computeDistance, computePathLength, resamplePath } from '@shared/domain/geo/GeoMath';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { findShortestPath } from '@shared/domain/route/TrailGraph';
import {
  ESCAPE_CHECK_INTERVAL_METERS,
  ROUTE_NODE_TOLERANCE_METERS,
  buildEscapeGeometry,
  collectEscapeCheckpoints,
  findEscapeRoutes,
  isRouteOnGraph,
} from '@shared/domain/route/EscapeRoute';
import type { FixtureRoute } from './EscapeRouteFixtures';
import {
  DENSE_NODE_SPACING_METERS,
  NODE_SPACING_METERS,
  collectFlatCandidates,
  createDenseGraph,
  createGraph,
  createResampledRoute,
  createRoute,
  nodePoint,
} from './EscapeRouteFixtures';

const graph = createGraph();
const route = createRoute(graph, ['m0', 'm10', 'm20']);

/** 출발·도착 + 샛길 끝 s3 */
const CANDIDATES: ExitCandidate[] = collectFlatCandidates(graph, route.waypoints);

const run = () => findEscapeRoutes({ graph, waypoints: route.waypoints, legs: route.legs, candidates: CANDIDATES });

describe('확인 지점 (F28-B)', () => {
  it('간격은 500 m', () => {
    expect(ESCAPE_CHECK_INTERVAL_METERS).toBe(500);
  });

  it('500 m마다 경로 위 가장 가까운 노드 + 중간 경유점, 출발·도착 지점 자신은 뺀다 (거리 순)', () => {
    const checkpoints = collectEscapeCheckpoints({ graph, waypoints: route.waypoints, legs: route.legs });

    // 500 → m4(444.8 m), 1000 → m9(1000.8 m), 경유점 m10, 1500 → m13(1445.5 m), 2000 → m18(2001.5 m)
    expect(checkpoints.map((checkpoint) => checkpoint.nodeId)).toEqual(['m4', 'm9', 'm10', 'm13', 'm18']);
    expect(checkpoints.map((checkpoint) => checkpoint.waypointIndex)).toEqual([null, null, 1, null, null]);
    expect(checkpoints.map((checkpoint) => checkpoint.distance)).toEqual(
      [4, 9, 10, 13, 18].map((count) => expect.closeTo(count * NODE_SPACING_METERS, 1)),
    );

    for (const checkpoint of checkpoints.filter((candidate) => candidate.waypointIndex === null)) {
      const mark = Math.round(checkpoint.distance / ESCAPE_CHECK_INTERVAL_METERS) * ESCAPE_CHECK_INTERVAL_METERS;

      // 표시 지점은 노드 간격의 절반 안에서 500 m 배수에 가장 가까운 노드
      expect(Math.abs(checkpoint.distance - mark)).toBeLessThanOrEqual(NODE_SPACING_METERS / 2);
    }
  });

  it('구간 위치(legIndex·vertexIndex)가 그 노드 좌표를 가리킨다', () => {
    const checkpoints = collectEscapeCheckpoints({ graph, waypoints: route.waypoints, legs: route.legs });

    for (const checkpoint of checkpoints) {
      expect(route.legs[checkpoint.legIndex]?.[checkpoint.vertexIndex]).toEqual(nodePoint(graph, checkpoint.nodeId));
    }
  });

  it('500 m보다 짧은 경로는 중간 경유점만 확인한다', () => {
    const short = createRoute(graph, ['m0', 'm2', 'm4']);

    expect(collectEscapeCheckpoints({ graph, waypoints: short.waypoints, legs: short.legs }).map((c) => c.nodeId)).toEqual([
      'm2',
    ]);
  });
});

describe('확인 지점 — 경유점 자리 판정은 노드 id로 (F28-B)', () => {
  const p = (offset: number): GeoPoint => ({ lng: 127.05, lat: 37.6 + offset });
  /** 경유점 좌표를 그대로 이어 20 m로 리샘플한 구간 (그래프에 다시 붙인 경로 흉내) */
  const toResampledLegs = (waypoints: Array<{ nodeId: string; point: GeoPoint }>): GeoPoint[][] =>
    waypoints.slice(1).map((waypoint, index) => resamplePath([waypoints[index]!.point, waypoint.point], 20));

  it('경유점 좌표가 노드에서 약 15 m 떨어져 있어도 그 노드는 경유점 확인 지점으로 한 번만 나온다', () => {
    const waypoints = [
      { nodeId: 'm0', point: p(0) },
      { nodeId: 'm9', point: p(0.009128) },
      { nodeId: 'm20', point: p(0.02) },
    ];
    const checkpoints = collectEscapeCheckpoints({ graph, waypoints, legs: toResampledLegs(waypoints) });
    const m9 = checkpoints.filter((checkpoint) => checkpoint.nodeId === 'm9');

    expect(m9).toHaveLength(1);
    expect(m9[0]!.waypointIndex).toBe(1);
  });

  it('경유점이 아닌 노드는 경유점 누적 거리 10 m 안이어도 500 m 확인 지점으로 남는다', () => {
    // m10 경유점 좌표를 m9에서 약 5.5 m 북쪽에 둔다 — 1000 m 표시에 가장 가까운 노드는 m9
    const waypoints = [
      { nodeId: 'm0', point: p(0) },
      { nodeId: 'm10', point: p(0.00905) },
      { nodeId: 'm20', point: p(0.02) },
    ];
    const checkpoints = collectEscapeCheckpoints({ graph, waypoints, legs: toResampledLegs(waypoints) });

    expect(checkpoints.find((checkpoint) => checkpoint.nodeId === 'm9')?.waypointIndex).toBeNull();
    expect(checkpoints.find((checkpoint) => checkpoint.nodeId === 'm10')?.waypointIndex).toBe(1);
  });
});

describe('findEscapeRoutes — 다중 출발 최단 거리 (F28-B)', () => {
  it('확인 지점마다 가장 가까운 하산 지점·거리·경로', () => {
    const routes = run();

    expect(routes.map((escape) => [escape.checkpoint.nodeId, escape.exit?.nodeId, escape.exit?.kind])).toEqual([
      ['m4', 'm0', ExitKind.ROUTE_START],
      ['m9', 's3', ExitKind.TRAIL_END],
      ['m10', 's3', ExitKind.TRAIL_END],
      ['m13', 's3', ExitKind.TRAIL_END],
      ['m18', 'm20', ExitKind.ROUTE_END],
    ]);

    for (const escape of routes) {
      expect(escape.path[0]).toEqual(escape.checkpoint.point);
      expect(escape.path.at(-1)).toEqual(escape.exit?.point);
      expect(escape.distance).toBeCloseTo(computePathLength(escape.path), 6);
    }
  });

  it('거리는 후보마다 따로 구한 최단 경로 중 최솟값과 같다', () => {
    for (const escape of run()) {
      const best = Math.min(
        ...CANDIDATES.map((candidate) => {
          const path = findShortestPath(graph, escape.checkpoint.nodeId, candidate.nodeId);

          return path ? computePathLength(path) : Number.POSITIVE_INFINITY;
        }),
      );

      expect(escape.distance).toBeCloseTo(best, 6);
    }
  });

  it('탈출 거리가 가장 긴 확인 지점 하나만 "하산이 가장 먼 지점"이다', () => {
    const routes = run();

    expect(routes.filter((escape) => escape.isFarthest).map((escape) => escape.checkpoint.nodeId)).toEqual(['m13']);
  });

  it('하산 지점에 닿지 못하는 확인 지점은 "하산 지점 없음"으로 남는다', () => {
    const unreachable: ExitCandidate[] = [
      { nodeId: 'i0', kind: ExitKind.PARKING, name: '외딴 주차장', point: nodePoint(graph, 'i0') },
    ];
    const routes = findEscapeRoutes({ graph, waypoints: route.waypoints, legs: route.legs, candidates: unreachable });

    expect(routes).toHaveLength(5);

    for (const escape of routes) {
      expect(escape).toMatchObject({ exit: null, path: [], distance: null, isFarthest: false });
    }
  });

  it('확인 지점이 곧 하산 지점(탈출 거리 0)이면 그 지점은 결과에서 뺀다', () => {
    const atCheckpoint: ExitCandidate[] = [
      { nodeId: 'm10', kind: ExitKind.PARKING, name: '중간 주차장', point: nodePoint(graph, 'm10') },
    ];
    const routes = findEscapeRoutes({ graph, waypoints: route.waypoints, legs: route.legs, candidates: atCheckpoint });

    expect(routes.map((escape) => escape.checkpoint.nodeId)).toEqual(['m4', 'm9', 'm13', 'm18']);
    expect(routes.every((escape) => escape.distance !== 0)).toBe(true);
  });

  it('8자처럼 출발 지점을 중간에 다시 지나면 그 자리(탈출 거리 0)는 행이 되지 않는다', () => {
    const loop = createRoute(graph, ['m0', 'm10', 'm0', 'm20']);
    const routes = findEscapeRoutes({ ...loop, graph, candidates: collectFlatCandidates(graph, loop.waypoints) });

    expect(routes.length).toBeGreaterThan(0);
    expect(routes.some((escape) => escape.checkpoint.nodeId === 'm0')).toBe(false);
    expect(routes.every((escape) => escape.distance === null || escape.distance > 0)).toBe(true);
  });
});

describe('findEscapeRoutes — 빈 입력 (F28-B)', () => {
  it('후보가 하나도 없으면 확인 지점마다 "하산 지점 없음" (표시 방식 NO_EXIT)', () => {
    const routes = findEscapeRoutes({ graph, waypoints: route.waypoints, legs: route.legs, candidates: [] });

    expect(routes.map((escape) => escape.checkpoint.nodeId)).toEqual(['m4', 'm9', 'm10', 'm13', 'm18']);
    expect(routes.every((escape) => escape.exit === null && escape.distance === null)).toBe(true);
  });

  it('그래프·경로가 없거나 그래프 밖 경로면 빈 결과', () => {
    expect(findEscapeRoutes({ graph: null, waypoints: route.waypoints, legs: route.legs, candidates: CANDIDATES })).toEqual(
      [],
    );
    expect(findEscapeRoutes({ graph, waypoints: [], legs: [], candidates: CANDIDATES })).toEqual([]);
    expect(
      findEscapeRoutes({ graph, waypoints: route.waypoints.slice(0, 1), legs: [], candidates: CANDIDATES }),
    ).toEqual([]);

    // 가져온 GPX: 경유점이 그래프 노드에 붙어 있지 않다
    const imported = route.waypoints.map((waypoint) => ({ nodeId: null, point: waypoint.point }));

    expect(findEscapeRoutes({ graph, waypoints: imported, legs: route.legs, candidates: CANDIDATES })).toEqual([]);
  });

  it('isRouteOnGraph: 경유점 2개 이상이 모두 그래프 노드일 때만', () => {
    expect(isRouteOnGraph(graph, route.waypoints)).toBe(true);
    expect(isRouteOnGraph(null, route.waypoints)).toBe(false);
    expect(isRouteOnGraph(graph, route.waypoints.slice(0, 1))).toBe(false);
    expect(isRouteOnGraph(graph, [...route.waypoints, { nodeId: 'missing', point: route.waypoints[0]!.point }])).toBe(
      false,
    );
    expect(isRouteOnGraph(graph, [route.waypoints[0]!, { nodeId: null, point: route.waypoints[1]!.point }])).toBe(false);
  });
});

/** 경로 바꾸기 결과의 불변식: 구간 수 = 경유점 수 − 1, 각 구간은 앞 경유점에서 시작해 다음 경유점에서 끝난다 */
const expectGeometryInvariants = (geometry: NonNullable<ReturnType<typeof buildEscapeGeometry>>): void => {
  expect(geometry.legs).toHaveLength(geometry.waypoints.length - 1);
  expect(geometry.slots.stayMinutes).toHaveLength(geometry.waypoints.length);
  expect(geometry.slots.overnights).toHaveLength(geometry.waypoints.length);

  geometry.legs.forEach((leg, index) => {
    expect(leg[0]).toEqual(geometry.waypoints[index]!.point);
    expect(leg.at(-1)).toEqual(geometry.waypoints[index + 1]!.point);
  });
};

const checkpointIdsOf = (target: TrailGraph, fixture: FixtureRoute): string[] =>
  collectEscapeCheckpoints({ graph: target, waypoints: fixture.waypoints, legs: fixture.legs }).map((c) => c.nodeId);

describe('불러온 계획·GPX를 그래프에 붙인 경로 — 꼭짓점이 노드가 아닌 20 m 리샘플 점열 (F28-B·D)', () => {
  const cases = [
    { label: '노드 간격 111 m', target: graph, nodeIds: ['m0', 'm10', 'm20'], spacing: NODE_SPACING_METERS },
    { label: '노드 간격 44 m', target: createDenseGraph(), nodeIds: ['d0', 'd25', 'd50'], spacing: DENSE_NODE_SPACING_METERS },
  ];

  describe.each(cases)('$label', ({ target, nodeIds, spacing }) => {
    const graphRoute = createRoute(target, nodeIds);
    const resampled = createResampledRoute(target, nodeIds);
    const candidates = collectFlatCandidates(target, resampled.waypoints, { s3: 300, e3: 300 });
    const routes = findEscapeRoutes({ ...resampled, graph: target, candidates });

    it('경로가 그래프 위라고 본다 (경유점은 노드에 붙어 있다)', () => {
      expect(isRouteOnGraph(target, resampled.waypoints)).toBe(true);
      expect(resampled.legs[0]!.length).toBeGreaterThan(graphRoute.legs[0]!.length);
    });

    it('500 m 확인 지점이 빠지지 않는다 — 그래프로 만든 경로와 같은 노드', () => {
      const checkpoints = collectEscapeCheckpoints({ graph: target, ...resampled });

      expect(checkpoints.map((checkpoint) => checkpoint.nodeId)).toEqual(checkpointIdsOf(target, graphRoute));
      expect(checkpoints.filter((checkpoint) => checkpoint.waypointIndex === null)).toHaveLength(4);

      for (const checkpoint of checkpoints.filter((candidate) => candidate.waypointIndex === null)) {
        const mark = Math.round(checkpoint.distance / ESCAPE_CHECK_INTERVAL_METERS) * ESCAPE_CHECK_INTERVAL_METERS;

        expect(Math.abs(checkpoint.distance - mark)).toBeLessThanOrEqual(spacing / 2 + ROUTE_NODE_TOLERANCE_METERS);
      }
    });

    it('확인 지점의 누적 거리는 노드를 경로에 투영한 위치 기준', () => {
      const graphCheckpoints = collectEscapeCheckpoints({ graph: target, ...graphRoute });
      const checkpoints = collectEscapeCheckpoints({ graph: target, ...resampled });

      checkpoints.forEach((checkpoint, index) => {
        expect(checkpoint.distance).toBeCloseTo(graphCheckpoints[index]!.distance, 0);
        expect(checkpoint.point).toEqual(nodePoint(target, checkpoint.nodeId));
      });
    });

    it('바꾸면 불변식을 지키고 되돌아가는 꼬리가 없다 — 바꾼 경로 길이 = 확인 지점까지 거리 + 표의 탈출 거리', () => {
      const stayMinutes = [0, 15, 0];
      const reachable = routes.filter((escape) => escape.exit !== null);

      expect(reachable.length).toBeGreaterThan(0);

      for (const escape of reachable) {
        const geometry = buildEscapeGeometry({
          ...resampled,
          slots: { stayMinutes, overnights: [] },
          route: escape,
        });

        expect(geometry).not.toBeNull();
        expectGeometryInvariants(geometry!);

        const keptLength = geometry!.legs.slice(0, -1).reduce((sum, leg) => sum + computePathLength(leg), 0);
        const escapeLength = computePathLength(geometry!.legs.at(-1)!);

        // 꼬리(약 15 m 되돌아감)가 있으면 2배로 늘어난다 — 노드와 경로 사이(2 m) 어긋남만 허용
        expect(Math.abs(keptLength - escape.checkpoint.distance)).toBeLessThanOrEqual(ROUTE_NODE_TOLERANCE_METERS);
        expect(Math.abs(escapeLength - escape.distance!)).toBeLessThanOrEqual(ROUTE_NODE_TOLERANCE_METERS);
      }
    });

    it('경로 중간에서 바꾸면 새 경유점은 그 노드 좌표이고, 잘린 구간의 끝 직전 점은 노드보다 앞에 있다', () => {
      const middle = routes.find((escape) => escape.checkpoint.waypointIndex === null && escape.exit !== null)!;
      const geometry = buildEscapeGeometry({
        ...resampled,
        slots: { stayMinutes: [0, 15, 0], overnights: [] },
        route: middle,
      })!;
      const insertedIndex = middle.checkpoint.legIndex + 1;
      const cut = geometry.legs[middle.checkpoint.legIndex]!;

      expect(geometry.waypoints[insertedIndex]).toEqual({ nodeId: middle.checkpoint.nodeId, point: middle.checkpoint.point });
      expect(cut.at(-1)).toEqual(middle.checkpoint.point);
      // 직전 점에서 노드까지 거리가 그 점에서 다음 리샘플 간격(20 m)을 넘지 않는다 — 노드를 지나쳤다가 되돌아오지 않는다
      expect(computeDistance(cut.at(-2)!, cut.at(-1)!)).toBeLessThanOrEqual(20 + ROUTE_NODE_TOLERANCE_METERS);
      expect(geometry.legs.at(-1)![0]).toEqual(middle.checkpoint.point);
    });
  });
});

describe('같은 노드를 연속 경유점으로 찍은 경로 (F28-B)', () => {
  const doubled = createRoute(graph, ['m0', 'm10', 'm10', 'm20']);

  it('길이 0 구간이 있어도 경유점 확인 지점이 사라지지 않고 하나로 본다 (마지막 경유점 번호)', () => {
    const checkpoints = collectEscapeCheckpoints({ graph, ...doubled });
    const waypointCheckpoints = checkpoints.filter((checkpoint) => checkpoint.waypointIndex !== null);

    expect(waypointCheckpoints.map((checkpoint) => [checkpoint.nodeId, checkpoint.waypointIndex])).toEqual([['m10', 2]]);
    expect(checkpoints.map((checkpoint) => checkpoint.nodeId)).toEqual(['m4', 'm9', 'm10', 'm13', 'm18']);
  });

  it('그 경유점에서 바꾸면 두 경유점의 머묾을 모두 남긴다', () => {
    const routes = findEscapeRoutes({ ...doubled, graph, candidates: collectFlatCandidates(graph, doubled.waypoints) });
    const atM10 = routes.find((escape) => escape.checkpoint.nodeId === 'm10')!;
    const geometry = buildEscapeGeometry({
      ...doubled,
      slots: { stayMinutes: [0, 10, 20, 0], overnights: [] },
      route: atM10,
    })!;

    expect(geometry.waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['m0', 'm10', 'm10', 's3']);
    expect(geometry.slots.stayMinutes).toEqual([0, 10, 20, 0]);
    expectGeometryInvariants(geometry);
  });

  it('출발·도착 자리에 겹친 중복 경유점은 확인 지점이 아니다', () => {
    const atEnds = createRoute(graph, ['m0', 'm0', 'm10', 'm20', 'm20']);
    const waypointCheckpoints = collectEscapeCheckpoints({ graph, ...atEnds }).filter(
      (checkpoint) => checkpoint.waypointIndex !== null,
    );

    expect(waypointCheckpoints.map((checkpoint) => [checkpoint.nodeId, checkpoint.waypointIndex])).toEqual([['m10', 2]]);
  });
});
