import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExitKind } from '@shared/model/ExitKind';
import type { EscapeRoute, ExitCandidate } from '@shared/model/EscapeRoute';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildEscapeGeometry, findEscapeRoutes } from '@shared/domain/route/EscapeRoute';
import { findShortestPath } from '@shared/domain/route/TrailGraph';
import { LoadState } from '@renderer/model/LoadState';
import { applyEscapeRoute, isEscapeUndoAvailable, undoEscapeRoute } from '@renderer/service/EscapeRouteService';
import { addWaypointAt } from '@renderer/service/RouteService';
import { useEscapeRouteStore } from '@renderer/state/EscapeRouteStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { TRAILS, collectFlatCandidates, createGraph, createRoute, nodePoint } from './EscapeRouteFixtures';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/map/MapRegistry', () => ({ getMap: vi.fn(() => null) }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: {
    sampleElevations: vi.fn(async (points: unknown[]) => ({ elevations: points.map(() => 300), missingCount: 0 })),
    sampleElevationValues: vi.fn(async (points: unknown[]) => ({
      values: points.map(() => 300),
      missingCount: 0,
      loadedTileCount: 1,
    })),
  },
}));

const MOUNTAIN: Mountain = {
  id: 'mt',
  name: '시험산',
  region: '서울',
  elevation: 700,
  summit: { lng: 127.05, lat: 37.61 },
};

const graph = createGraph();

const NETWORK: TrailNetwork = {
  bounds: { south: 37.5, west: 127.0, north: 37.8, east: 127.3 },
  trails: TRAILS,
  pois: [],
  fetchedAt: '2026-12-08T00:00:00.000Z',
};

const readNodeIds = (): Array<string | null> => useRouteStore.getState().waypoints.map((waypoint) => waypoint.nodeId);

const readStay = (): number[] => useRouteStore.getState().timetable.stayMinutes;

const setStay = (stayMinutes: number[]): void => {
  const { timetable, setTimetable } = useRouteStore.getState();

  setTimetable({ ...timetable, stayMinutes });
};

const candidatesFor = (waypoints: Array<{ nodeId: string | null; point: GeoPoint }>): ExitCandidate[] =>
  collectFlatCandidates(graph, waypoints);

/** 경유점 추가·바꾸기·되돌리기가 기다리지 않고 시작한 경로 분석(analyzeRoute)이 끝날 때까지 기다린다 — 다음 테스트에 끼어들지 않게 */
const waitForRouteAnalysis = async (): Promise<void> => {
  await vi.waitFor(() => expect(useRouteStore.getState().analysisState).not.toBe(LoadState.LOADING));
};

const escapeAt = (nodeId: string): EscapeRoute => {
  const { waypoints, legs } = useRouteStore.getState();
  const routes = findEscapeRoutes({ graph, waypoints, legs, candidates: candidatesFor(waypoints) });
  const found = routes.find((escape) => escape.checkpoint.nodeId === nodeId);

  if (!found) {
    throw new Error(`확인 지점 없음: ${nodeId}`);
  }

  return found;
};

const buildRoute = (nodeIds: string[]): void => {
  for (const nodeId of nodeIds) {
    addWaypointAt(nodePoint(graph, nodeId));
  }
};

describe('buildEscapeGeometry — 확인 지점까지 남기고 탈출로를 잇는다 (F28-D)', () => {
  const route = createRoute(graph, ['m0', 'm10', 'm20']);
  const routes = findEscapeRoutes({ ...route, graph, candidates: candidatesFor(route.waypoints) });
  const at = (nodeId: string): EscapeRoute => routes.find((escape) => escape.checkpoint.nodeId === nodeId)!;
  const build = (escape: EscapeRoute) =>
    buildEscapeGeometry({ ...route, slots: { stayMinutes: [0, 15, 0], overnights: [] }, route: escape });

  it('경유점에서 하산: 그 경유점까지 자르고 하산 지점을 끝 경유점으로 붙인다', () => {
    const result = build(at('m10'));

    expect(result?.waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['m0', 'm10', 's3']);
    expect(result?.legs).toEqual([route.legs[0], at('m10').path]);
    expect(result?.slots.stayMinutes).toEqual([0, 15, 0]);
  });

  it('경유점이 아닌 지점에서 하산: 그 자리에 경유점을 넣고 구간을 나눈다 (새 경유점 머묾 0, 잘린 경유점 값은 버린다)', () => {
    const result = build(at('m13'));

    expect(result?.waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['m0', 'm10', 'm13', 's3']);
    expect(result?.waypoints[2]?.point).toEqual(nodePoint(graph, 'm13'));
    expect(result?.legs).toEqual([route.legs[0], findShortestPath(graph, 'm10', 'm13'), at('m13').path]);
    expect(result?.slots.stayMinutes).toEqual([0, 15, 0, 0]);
  });

  it('첫 구간 중간에서 출발 지점으로 되돌아가는 탈출로', () => {
    const result = build(at('m4'));

    expect(at('m4').exit?.kind).toBe(ExitKind.ROUTE_START);
    expect(result?.waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['m0', 'm4', 'm0']);
    expect(result?.legs).toEqual([findShortestPath(graph, 'm0', 'm4'), at('m4').path]);
    expect(result?.slots.stayMinutes).toEqual([0, 0, 0]);
  });

  it('확인 지점이 곧 하산 지점(거리 0)이면 그 지점에서 경로를 끝낸다', () => {
    const atCheckpoint: EscapeRoute = {
      ...at('m10'),
      exit: { nodeId: 'm10', kind: ExitKind.PARKING, name: '주차장', point: nodePoint(graph, 'm10') },
      path: [nodePoint(graph, 'm10')],
      distance: 0,
    };
    const result = build(atCheckpoint);

    expect(result?.waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['m0', 'm10']);
    expect(result?.legs).toEqual([route.legs[0]]);
    expect(result?.slots.stayMinutes).toEqual([0, 15]);
  });

  it('하산 지점이 없거나 구간 위치가 맞지 않으면 null', () => {
    expect(build({ ...at('m10'), exit: null, path: [], distance: null })).toBeNull();
    expect(build({ ...at('m13'), checkpoint: { ...at('m13').checkpoint, legIndex: 9 } })).toBeNull();
  });
});

describe('applyEscapeRoute·undoEscapeRoute — 경로 변경과 되돌리기 (F28-D)', () => {
  beforeEach(async () => {
    useSubscriptionStore.getState().setLoaded(null, Date.parse('2026-12-08T00:00:00.000Z'), true);
    useRouteStore.getState().resetRoute();
    useEscapeRouteStore.getState().reset();
    useExploreStore.getState().setMountain(MOUNTAIN);
    useExploreStore.getState().setNetwork(NETWORK, graph, LoadState.READY);
    buildRoute(['m0', 'm10', 'm20']);
    setStay([0, 15, 0]);
    await waitForRouteAnalysis();
  });

  afterEach(async () => {
    await waitForRouteAnalysis();
  });

  it('형상과 머묾 배열이 한 번의 set으로 함께 바뀐다 (길이가 어긋난 중간 상태 없음)', () => {
    const escape = escapeAt('m13');
    const emitted: Array<[number, number]> = [];
    const unsubscribe = useRouteStore.subscribe((state, previous) => {
      if (state.waypoints !== previous.waypoints || state.timetable !== previous.timetable) {
        emitted.push([state.waypoints.length, state.timetable.stayMinutes.length]);
      }
    });

    expect(applyEscapeRoute(escape)).toBe(true);
    unsubscribe();

    expect(emitted).toEqual([[4, 4]]);
    expect(readNodeIds()).toEqual(['m0', 'm10', 'm13', 's3']);
    expect(readStay()).toEqual([0, 15, 0, 0]);
    expect(useRouteStore.getState().legs.at(-1)).toEqual(escape.path);
    expect(useRouteStore.getState().sourcePath).toBeNull();
  });

  it('되돌리면 바꾸기 전 경유점·구간·머묾으로 돌아간다', () => {
    const before = useRouteStore.getState();
    const legsBefore = before.legs;

    applyEscapeRoute(escapeAt('m13'));

    expect(isEscapeUndoAvailable(useEscapeRouteStore.getState().undo, useRouteStore.getState().waypoints)).toBe(true);
    expect(undoEscapeRoute()).toBe(true);
    expect(readNodeIds()).toEqual(['m0', 'm10', 'm20']);
    expect(useRouteStore.getState().legs).toEqual(legsBefore);
    expect(readStay()).toEqual([0, 15, 0]);
    expect(useEscapeRouteStore.getState().undo).toBeNull();
    expect(undoEscapeRoute()).toBe(false);
  });

  it('바꾼 뒤 경로를 다시 고치면 되돌리기는 사라진다 (나중 편집을 덮어쓰지 않는다)', () => {
    applyEscapeRoute(escapeAt('m10'));
    addWaypointAt(nodePoint(graph, 's2'));

    const edited = readNodeIds();

    expect(isEscapeUndoAvailable(useEscapeRouteStore.getState().undo, useRouteStore.getState().waypoints)).toBe(false);
    expect(undoEscapeRoute()).toBe(false);
    expect(readNodeIds()).toEqual(edited);
  });

  it('바꾸면 고른 탈출로 선택을 지운다', () => {
    const escape = escapeAt('m10');

    useEscapeRouteStore.getState().setSelectedKey('anything');
    applyEscapeRoute(escape);

    expect(useEscapeRouteStore.getState().selectedKey).toBeNull();
  });

  it('잠긴 계정이면 바꾸지 않는다', () => {
    const escape = escapeAt('m10');

    useSubscriptionStore.getState().setLoaded(null, Date.parse('2026-12-08T00:00:00.000Z'), false);

    expect(applyEscapeRoute(escape)).toBe(false);
    expect(readNodeIds()).toEqual(['m0', 'm10', 'm20']);
  });
});
