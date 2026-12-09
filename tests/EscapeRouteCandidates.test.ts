import { describe, expect, it } from 'vitest';
import { ExitKind } from '@shared/model/ExitKind';
import type { ExitCandidate } from '@shared/model/EscapeRoute';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { decodeTrailTile } from '@shared/domain/trailtile/TrailTileFormat';
import type { RouteElevationSummary } from '@shared/domain/route/EscapeRoute';
import {
  EXIT_MAX_ABOVE_ROUTE_MIN_METERS,
  EXIT_MERGE_RADIUS_METERS,
  MAX_TRAIL_END_SAMPLES,
  PARKING_SNAP_RADIUS_METERS,
  ROUTE_NODE_TOLERANCE_METERS,
  TRAIL_END_POI_RADIUS_METERS,
  TRAIL_END_SAMPLE_RADIUS_METERS,
  collectEscapeCheckpoints,
  collectExitCandidates,
  listTrailEndNodeIds,
  selectTrailEndSampleIds,
} from '@shared/domain/route/EscapeRoute';
import { buildTrailTiles } from '../scripts/trail-tiles/TrailTileBuilder';
import { createGraph, createRoute, nodePoint, offsetEast, parkingPoi } from './EscapeRouteFixtures';

const graph = createGraph();
const route = createRoute(graph, ['m0', 'm10', 'm20']);

const FLAT_ROUTE: RouteElevationSummary = { min: 300, start: 300, end: 300 };
const TRAIL_END_IDS = listTrailEndNodeIds(graph);

const collect = ({
  pois = [],
  elevations = {},
  routeElevations = FLAT_ROUTE,
}: {
  pois?: Poi[];
  elevations?: Record<string, number>;
  routeElevations?: RouteElevationSummary;
}): ExitCandidate[] =>
  collectExitCandidates({
    graph,
    pois,
    waypoints: route.waypoints,
    trailEndNodeIds: TRAIL_END_IDS,
    nodeElevations: new Map(Object.entries(elevations)),
    routeElevations,
  });

const summarize = (candidates: ExitCandidate[]) =>
  candidates.map((candidate) => ({ nodeId: candidate.nodeId, kind: candidate.kind, name: candidate.name }));

describe('하산 지점 후보 상수 (F28-A)', () => {
  it('스펙의 값', () => {
    expect(PARKING_SNAP_RADIUS_METERS).toBe(150);
    expect(EXIT_MAX_ABOVE_ROUTE_MIN_METERS).toBe(100);
    expect(ROUTE_NODE_TOLERANCE_METERS).toBe(5);
    expect(TRAIL_END_SAMPLE_RADIUS_METERS).toBe(3000);
    expect(TRAIL_END_POI_RADIUS_METERS).toBe(300);
    expect(EXIT_MERGE_RADIUS_METERS).toBe(100);
    expect(MAX_TRAIL_END_SAMPLES).toBe(300);
  });
});

describe('collectExitCandidates — 종류별 후보 (F28-A)', () => {
  it('경로의 첫·마지막 경유점은 고도가 낮으면 출발 지점·도착 지점 후보다', () => {
    expect(summarize(collect({}))).toEqual([
      { nodeId: 'm0', kind: ExitKind.ROUTE_START, name: '출발 지점' },
      { nodeId: 'm20', kind: ExitKind.ROUTE_END, name: '도착 지점' },
    ]);
  });

  it('출발·도착 지점도 고도 기준(그 지점 고도 ≤ 경로 최저 + 100 m)을 통과해야 한다 — 정상에서 끝나는 경로의 도착 지점은 빠진다', () => {
    const summitEnd = collect({ routeElevations: { min: 300, start: 300, end: 700 } });

    expect(summarize(summitEnd)).toEqual([{ nodeId: 'm0', kind: ExitKind.ROUTE_START, name: '출발 지점' }]);
    expect(summarize(collect({ routeElevations: { min: 300, start: 400, end: 400.5 } }))).toEqual([
      { nodeId: 'm0', kind: ExitKind.ROUTE_START, name: '출발 지점' },
    ]);
  });

  it('출발·도착 지점이 모두 높고 다른 후보도 없으면 후보가 없다', () => {
    expect(collect({ routeElevations: { min: 300, start: 600, end: 700 } })).toEqual([]);
  });

  it('주차장 POI는 150 m 안의 가장 가까운 노드가 후보 — 이름이 없으면 "주차장", 멀면 빠진다', () => {
    const candidates = collect({
      pois: [
        parkingPoi('node/p1', offsetEast(nodePoint(graph, 'm5'), 120), '북문 주차장'),
        parkingPoi('node/p2', offsetEast(nodePoint(graph, 'm15'), 100)),
        parkingPoi('node/p3', offsetEast(nodePoint(graph, 'm7'), 200), '먼 주차장'),
      ],
    });

    expect(summarize(candidates)).toEqual([
      { nodeId: 'm5', kind: ExitKind.PARKING, name: '북문 주차장' },
      { nodeId: 'm15', kind: ExitKind.PARKING, name: '주차장' },
      { nodeId: 'm0', kind: ExitKind.ROUTE_START, name: '출발 지점' },
      { nodeId: 'm20', kind: ExitKind.ROUTE_END, name: '도착 지점' },
    ]);
    expect(candidates[0]?.point).toEqual(nodePoint(graph, 'm5'));
  });

  it('주차장이 아닌 POI는 하산 지점이 아니다', () => {
    const shelter: Poi = { id: 'node/h', kind: PoiKind.SHELTER, name: '대피소', point: nodePoint(graph, 'm5') };

    expect(collect({ pois: [shelter] }).map((candidate) => candidate.kind)).toEqual([
      ExitKind.ROUTE_START,
      ExitKind.ROUTE_END,
    ]);
  });
});

describe('collectExitCandidates — 등산로 끝의 고도 기준 (F28-A)', () => {
  it('차수 1 노드 중 고도 ≤ 경로 최저 + 100 m만 후보, 넘거나 고도를 모르면 뺀다', () => {
    const candidates = collect({ elevations: { s3: 400, i1: 400.5 } });

    expect(summarize(candidates)).toEqual([
      { nodeId: 'm0', kind: ExitKind.ROUTE_START, name: '출발 지점' },
      { nodeId: 'm20', kind: ExitKind.ROUTE_END, name: '도착 지점' },
      { nodeId: 's3', kind: ExitKind.TRAIL_END, name: '등산로 끝' },
    ]);
  });

  it('300 m 안의 가장 가까운 이름 있는 POI로 "○○ 부근 등산로 끝"이라 부른다 (이름 없는 POI는 건너뛴다)', () => {
    const s3 = nodePoint(graph, 's3');
    const pois: Poi[] = [
      { id: 'node/a', kind: PoiKind.VIEWPOINT, point: offsetEast(s3, 20) },
      { id: 'node/b', kind: PoiKind.PEAK, name: '비봉', point: offsetEast(s3, 150) },
      { id: 'node/c', kind: PoiKind.SPRING, name: '먼샘', point: offsetEast(s3, 280) },
    ];

    expect(collect({ pois, elevations: { s3: 320 } }).at(-1)?.name).toBe('비봉 부근 등산로 끝');

    const farPois: Poi[] = [{ id: 'node/d', kind: PoiKind.PEAK, name: '먼봉', point: offsetEast(s3, 320) }];

    expect(collect({ pois: farPois, elevations: { s3: 320 } }).at(-1)?.name).toBe('등산로 끝');
  });

  it('경로 고도를 모르면(분석 실패 — NaN) 고도 기준 후보(출발·도착·등산로 끝)를 만들지 않고 주차장만 남는다', () => {
    const unknown: RouteElevationSummary = { min: Number.NaN, start: Number.NaN, end: Number.NaN };

    expect(collect({ elevations: { s3: 0 }, routeElevations: unknown })).toEqual([]);
    expect(
      summarize(
        collect({
          pois: [parkingPoi('node/p', offsetEast(nodePoint(graph, 'm5'), 30), '중간 주차장')],
          elevations: { s3: 0 },
          routeElevations: unknown,
        }),
      ),
    ).toEqual([{ nodeId: 'm5', kind: ExitKind.PARKING, name: '중간 주차장' }]);
  });
});

describe('collectExitCandidates — 가까운 후보 합치기 (F28-A)', () => {
  it('100 m 안의 후보는 하나로 합친다: 주차장 > 출발·도착 > 등산로 끝', () => {
    const candidates = collect({
      pois: [parkingPoi('node/p', offsetEast(nodePoint(graph, 'm0'), 40), '들머리 주차장')],
      // m0·m20은 차수 1이라 등산로 끝으로도 잡히지만 같은 자리의 상위 후보로 합쳐진다
      elevations: { m0: 300, m20: 300, s3: 300 },
    });

    expect(summarize(candidates)).toEqual([
      { nodeId: 'm0', kind: ExitKind.PARKING, name: '들머리 주차장' },
      { nodeId: 'm20', kind: ExitKind.ROUTE_END, name: '도착 지점' },
      { nodeId: 's3', kind: ExitKind.TRAIL_END, name: '등산로 끝' },
    ]);
  });

  it('100 m보다 떨어진 후보는 따로 남는다 (노드 간격 약 111 m)', () => {
    const candidates = collect({ pois: [parkingPoi('node/p', offsetEast(nodePoint(graph, 'm1'), 30))] });

    expect(candidates.map((candidate) => candidate.nodeId)).toEqual(['m1', 'm0', 'm20']);
  });

  it('같은 노드로 스냅되는 주차장 여럿은 먼저 나온 하나만 남는다', () => {
    const m5 = nodePoint(graph, 'm5');
    const candidates = collect({
      pois: [parkingPoi('node/p1', offsetEast(m5, 10), '제1주차장'), parkingPoi('node/p2', offsetEast(m5, 20), '제2주차장')],
    });

    expect(candidates.filter((candidate) => candidate.kind === ExitKind.PARKING).map((c) => c.name)).toEqual([
      '제1주차장',
    ]);
  });
});

describe('등산로 끝 고도 표본 고르기 (F28-C)', () => {
  it('차수 1 노드를 모두 찾는다', () => {
    expect(new Set(listTrailEndNodeIds(graph))).toEqual(new Set(['m0', 'm20', 's3', 'i0', 'i1']));
  });

  it('확인 지점들에 가까운 순으로 최대 개수만 고른다', () => {
    const checkpoints = collectEscapeCheckpoints({ graph, waypoints: route.waypoints, legs: route.legs });
    const all = selectTrailEndSampleIds(graph, TRAIL_END_IDS, checkpoints, MAX_TRAIL_END_SAMPLES);

    // 외딴 길 끝 i0·i1(약 13 km)은 확인 지점 영역 + 3 km 밖이라 보지 않는다
    expect(new Set(all)).toEqual(new Set(['m0', 'm20', 's3']));
    // 경유점 m10에서는 샛길 끝 s3(약 264 m)가 m0·m20(약 1.1 km)보다 가깝다
    const waypointOnly = checkpoints.filter((checkpoint) => checkpoint.waypointIndex !== null);

    expect(selectTrailEndSampleIds(graph, TRAIL_END_IDS, waypointOnly, 1)).toEqual(['s3']);
    expect(selectTrailEndSampleIds(graph, TRAIL_END_IDS, [], 10)).toEqual([]);
    expect(selectTrailEndSampleIds(graph, [], checkpoints, 10)).toEqual([]);
  });

  it('넘겨받은 등산로 끝 목록 안에서만 고른다', () => {
    const checkpoints = collectEscapeCheckpoints({ graph, waypoints: route.waypoints, legs: route.legs });

    expect(selectTrailEndSampleIds(graph, ['s3', 'i0'], checkpoints, 10)).toEqual(['s3']);
  });
});

describe('불러온 영역 경계의 가짜 끝 (F28-A — 해당 없음)', () => {
  it('등산로 타일은 선형을 칸 경계에서 자르지 않는다 — 걸치는 칸마다 전체 선형이 들어간다', () => {
    // 경도 127.0999 → 127.1001: 0.1° 칸 경계(127.1)를 지난다
    const trail: Trail = {
      id: 'way/9',
      kind: TrailKind.PATH,
      points: [
        { lng: 127.0995, lat: 37.65 },
        { lng: 127.0999, lat: 37.65 },
        { lng: 127.1001, lat: 37.65 },
        { lng: 127.1005, lat: 37.65 },
      ],
      nodeIds: ['1', '2', '3', '4'],
    };
    const { tiles } = buildTrailTiles({ trails: [trail], pois: [], builtAt: '2026-12-08T00:00:00.000Z', osmTimestamp: null });

    expect([...tiles.keys()]).toEqual(['1270_376', '1271_376']);

    for (const tile of tiles.values()) {
      expect(decodeTrailTile(tile).trails[0]?.nodeIds).toEqual(['1', '2', '3', '4']);
    }
  });
});
