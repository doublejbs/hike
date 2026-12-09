import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EscapeRoute } from '@shared/model/EscapeRoute';
import type { Mountain } from '@shared/model/Mountain';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildEscapeGeometry, findEscapeRoutes } from '@shared/domain/route/EscapeRoute';
import {
  appendWaypointSlots,
  pickWaypointSlots,
  removeWaypointSlotsAt,
  resizeWaypointSlots,
  reverseWaypointSlots,
} from '@shared/domain/route/TimetableSettingsRules';
import { LoadState } from '@renderer/model/LoadState';
import { applyEscapeRoute, undoEscapeRoute } from '@renderer/service/EscapeRouteService';
import {
  addWaypointAt,
  clearRoute,
  removeWaypoint,
  reverseRoute,
  undoWaypoint,
} from '@renderer/service/RouteService';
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
    sampleElevations: vi.fn(async (points: unknown[]) => ({
      elevations: points.map(() => 300),
      missingCount: 0,
    })),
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

const readNodeIds = (): Array<string | null> =>
  useRouteStore.getState().waypoints.map((waypoint) => waypoint.nodeId);

const readSlots = () => pickWaypointSlots(useRouteStore.getState().timetable);

const setSlots = (stayMinutes: number[], overnights: (string | null)[]): void => {
  const { timetable, setTimetable } = useRouteStore.getState();

  setTimetable({ ...timetable, stayMinutes, overnights });
};

const buildRoute = (nodeIds: string[]): void => {
  for (const nodeId of nodeIds) {
    addWaypointAt(nodePoint(graph, nodeId));
  }
};

const waitForRouteAnalysis = async (): Promise<void> => {
  await vi.waitFor(() => expect(useRouteStore.getState().analysisState).not.toBe(LoadState.LOADING));
};

const escapeAt = (nodeId: string): EscapeRoute => {
  const { waypoints, legs } = useRouteStore.getState();
  const candidates = collectFlatCandidates(graph, waypoints);
  const found = findEscapeRoutes({ graph, waypoints, legs, candidates }).find(
    (escape) => escape.checkpoint.nodeId === nodeId,
  );

  if (!found) {
    throw new Error(`확인 지점 없음: ${nodeId}`);
  }

  return found;
};

describe('경유점 자리 배열(머묾·숙박) — 순수 함수 (F30-A)', () => {
  const slots = { stayMinutes: [0, 20, 30, 0], overnights: [null, '07:00', null, null] };

  it('같은 변환을 두 배열에 함께 적용한다 (빈 자리는 머묾 0·숙박 null)', () => {
    expect(resizeWaypointSlots(slots, 5)).toEqual({
      stayMinutes: [0, 20, 30, 0, 0],
      overnights: [null, '07:00', null, null, null],
    });
    expect(appendWaypointSlots({ stayMinutes: [0, 20], overnights: [] }, 2, 1)).toEqual({
      stayMinutes: [0, 20, 0],
      overnights: [null, null, null],
    });
    expect(removeWaypointSlotsAt(slots, 4, 1)).toEqual({
      stayMinutes: [0, 30, 0],
      overnights: [null, null, null],
    });
    expect(reverseWaypointSlots(slots, 4)).toEqual({
      stayMinutes: [0, 30, 20, 0],
      overnights: [null, null, '07:00', null],
    });
  });

  it('숙박 필드가 없는 옛 설정은 빈 배열로 꺼낸다', () => {
    expect(pickWaypointSlots({ stayMinutes: [0, 10] })).toEqual({ stayMinutes: [0, 10], overnights: [] });
  });

  it('입력 배열을 바꾸지 않는다', () => {
    reverseWaypointSlots(slots, 4);
    removeWaypointSlotsAt(slots, 4, 1);
    appendWaypointSlots(slots, 4, 2);

    expect(slots).toEqual({ stayMinutes: [0, 20, 30, 0], overnights: [null, '07:00', null, null] });
  });

  it('탈출로 형상: 잘린 경유점의 숙박은 버리고 새 경유점은 숙박 아님', () => {
    const route = createRoute(graph, ['m0', 'm10', 'm20']);
    const escape = findEscapeRoutes({
      ...route,
      graph,
      candidates: collectFlatCandidates(graph, route.waypoints),
    }).find((candidate) => candidate.checkpoint.nodeId === 'm13')!;
    const result = buildEscapeGeometry({
      ...route,
      slots: { stayMinutes: [0, 15, 0], overnights: [null, '06:00', null] },
      route: escape,
    });

    expect(result?.slots).toEqual({ stayMinutes: [0, 15, 0, 0], overnights: [null, '06:00', null, null] });
  });
});

describe('경유점 편집과 숙박 배열 동기화 — RouteService·탈출로 (F30-A)', () => {
  beforeEach(async () => {
    useSubscriptionStore.getState().setLoaded(null, Date.parse('2026-12-08T00:00:00.000Z'), true);
    useRouteStore.getState().resetRoute();
    useEscapeRouteStore.getState().reset();
    useExploreStore.getState().setMountain(MOUNTAIN);
    useExploreStore.getState().setNetwork(NETWORK, graph, LoadState.READY);
    useRouteStore.getState().setEditing(true);
    buildRoute(['m0', 'm5', 'm10', 'm20']);
    setSlots([0, 20, 35, 0], [null, '06:00', null, null]);
    await waitForRouteAnalysis();
  });

  afterEach(async () => {
    await waitForRouteAnalysis();
  });

  it('경유점을 추가하면 추가된 자리는 숙박 아님, 기존 값은 그 자리에 남는다', () => {
    buildRoute(['s3']);

    expect(readSlots()).toEqual({
      stayMinutes: [0, 20, 35, 0, 0],
      overnights: [null, '06:00', null, null, null],
    });
  });

  it('뒤집으면 숙박 배열도 뒤집는다', () => {
    reverseRoute();

    expect(readSlots()).toEqual({ stayMinutes: [0, 35, 20, 0], overnights: [null, null, '06:00', null] });
  });

  it('중간 경유점을 지우면 그 자리 숙박이 빠진다, 되돌리기는 마지막 자리를 뺀다', () => {
    removeWaypoint(1);

    expect(readNodeIds()).toEqual(['m0', 'm10', 'm20']);
    expect(readSlots()).toEqual({ stayMinutes: [0, 35, 0], overnights: [null, null, null] });

    setSlots([0, 35, 0], [null, '05:00', null]);
    undoWaypoint();

    expect(readSlots()).toEqual({ stayMinutes: [0, 35], overnights: [null, '05:00'] });
  });

  it('형상·머묾·숙박은 한 번에 바뀌어 길이가 어긋난 중간 상태가 보이지 않는다', () => {
    const mismatches: string[] = [];
    const unsubscribe = useRouteStore.subscribe((state) => {
      const { stayMinutes, overnights = [] } = state.timetable;

      if (stayMinutes.length !== state.waypoints.length || overnights.length !== state.waypoints.length) {
        mismatches.push(`${state.waypoints.length}/${stayMinutes.length}/${overnights.length}`);
      }
    });

    reverseRoute();
    removeWaypoint(1);
    buildRoute(['s3']);
    clearRoute();
    unsubscribe();

    expect(mismatches).toEqual([]);
  });

  it('전체 초기화는 숙박 배열도 비운다', () => {
    clearRoute();

    expect(readSlots()).toEqual({ stayMinutes: [], overnights: [] });
  });

  it('탈출로로 바꾸고 되돌리면 숙박 배열도 함께 바뀌고 되돌아간다', async () => {
    expect(applyEscapeRoute(escapeAt('m13'))).toBe(true);
    expect(readNodeIds()).toEqual(['m0', 'm5', 'm10', 'm13', 's3']);
    expect(readSlots()).toEqual({
      stayMinutes: [0, 20, 35, 0, 0],
      overnights: [null, '06:00', null, null, null],
    });

    await waitForRouteAnalysis();

    expect(undoEscapeRoute()).toBe(true);
    expect(readNodeIds()).toEqual(['m0', 'm5', 'm10', 'm20']);
    expect(readSlots()).toEqual({ stayMinutes: [0, 20, 35, 0], overnights: [null, '06:00', null, null] });
  });
});
