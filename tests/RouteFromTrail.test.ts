import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildTrailGraph, findShortestPath } from '@shared/domain/route/TrailGraph';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { selectMountain } from '@renderer/service/MountainService';
import { ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE } from '@renderer/service/RouteMountainPicker';
import {
  IMPORTED_ROUTE_APPEND_MESSAGE,
  ROUTE_DISCONNECTED_MESSAGE,
  TRAIL_NOT_ROUTABLE_MESSAGE,
  createRouteFromTrail,
} from '@renderer/service/RouteService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';

const mountains = vi.hoisted(() => ({
  near: { id: 'mt-near', name: '가까운산', region: '서울', elevation: 700, summit: { lng: 127.05, lat: 37.65 } },
}));

vi.mock('@renderer/data/Mountains', () => ({ MOUNTAINS: [mountains.near] }));
vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: {
    sampleElevations: vi.fn(async (points: unknown[]) => ({ elevations: points.map(() => 100), missingCount: 0 })),
  },
}));
vi.mock('@renderer/map/MapRegistry', () => ({ getMap: vi.fn(() => null) }));
vi.mock('@renderer/service/MountainService', async () => {
  const { useExploreStore: exploreStore } = await import('@renderer/state/ExploreStore');
  const { useSelectionStore: selectionStore } = await import('@renderer/state/SelectionStore');
  const { ObjectType: objectType } = await import('@renderer/model/ObjectType');

  return {
    selectMountain: vi.fn(async (mountain: Mountain) => {
      exploreStore.getState().setMountain(mountain);
      selectionStore.getState().select({ type: objectType.MOUNTAIN, id: mountain.id });
    }),
  };
});

const NEAR: Mountain = mountains.near;

const point = (lat: number, lng = 127.05): GeoPoint => ({ lng, lat });

/** 경로를 만들 등산로: a1 → a2 → a3 (북쪽으로) */
const TRAIL: Trail = {
  id: 'way/1',
  kind: TrailKind.PATH,
  points: [point(37.651), point(37.652), point(37.653)],
  nodeIds: ['a1', 'a2', 'a3'],
};

/** 남쪽에서 시작 노드(a1)로 들어오는 길: p0 → a1 */
const SOUTH_APPROACH: Trail = {
  id: 'way/2',
  kind: TrailKind.PATH,
  points: [point(37.649), point(37.651)],
  nodeIds: ['p0', 'a1'],
};

/** 북쪽에서 끝 노드(a3)로 들어오는 길: q0 → a3 */
const NORTH_APPROACH: Trail = {
  id: 'way/3',
  kind: TrailKind.PATH,
  points: [point(37.655), point(37.653)],
  nodeIds: ['q0', 'a3'],
};

/** 다른 길과 이어지지 않는 길 */
const ISLAND: Trail = {
  id: 'way/4',
  kind: TrailKind.PATH,
  points: [point(37.651, 127.06), point(37.652, 127.06)],
  nodeIds: ['z1', 'z2'],
};

/** 그래프에 노드가 없는 길 */
const ORPHAN: Trail = {
  id: 'way/5',
  kind: TrailKind.PATH,
  points: [point(37.651, 127.07), point(37.652, 127.07)],
  nodeIds: ['o1', 'o2'],
};

const ROUTED_TRAILS = [TRAIL, SOUTH_APPROACH, NORTH_APPROACH, ISLAND];
const GRAPH = buildTrailGraph(ROUTED_TRAILS);

const NETWORK: TrailNetwork = {
  bounds: { south: 37.6, west: 127.0, north: 37.7, east: 127.1 },
  trails: [...ROUTED_TRAILS, ORPHAN],
  pois: [],
  fetchedAt: '2026-12-08T00:00:00.000Z',
};

const nodePoint = (nodeId: string): GeoPoint => GRAPH.nodes.get(nodeId)!.point;

const toCoordinates = (points: GeoPoint[]): [number, number][] => points.map((entry) => [entry.lng, entry.lat]);

const startRouteAt = (nodeId: string): void => {
  useRouteStore.setState({ waypoints: [{ nodeId, point: nodePoint(nodeId) }], legs: [], sourcePath: null });
};

const readRoute = () => {
  const { waypoints, legs } = useRouteStore.getState();

  return { nodeIds: waypoints.map((waypoint) => waypoint.nodeId), legs: legs.map(toCoordinates) };
};

describe('이 등산로로 경로 만들기 (F26)', () => {
  beforeEach(() => {
    vi.mocked(showToast).mockClear();
    vi.mocked(selectMountain).mockClear();
    useExploreStore.getState().resetExplore();
    useRouteStore.getState().resetRoute();
    useSelectionStore.getState().select({ type: ObjectType.TRAIL, id: TRAIL.id });
    useExploreStore.getState().setMountain(NEAR);
    useExploreStore.getState().setNetwork(NETWORK, GRAPH, LoadState.READY);
    useRouteStore.getState().setEditing(true);
  });

  it('그래프 노드 id는 등산로 nodeIds와 같다', () => {
    expect(GRAPH.nodes.has(TRAIL.nodeIds[0]!)).toBe(true);
    expect(GRAPH.nodes.has(TRAIL.nodeIds.at(-1)!)).toBe(true);
  });

  it('경유점이 없으면 등산로 시작·끝을 경유점으로, 등산로 좌표를 구간으로 둔다', () => {
    createRouteFromTrail(TRAIL.id);

    expect(readRoute()).toEqual({ nodeIds: ['a1', 'a3'], legs: [toCoordinates(TRAIL.points)] });
    expect(useRouteStore.getState().waypoints[0]?.point).toEqual(nodePoint('a1'));
    expect(useSelectionStore.getState().selected).toEqual({ type: ObjectType.TRAIL, id: TRAIL.id });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('작성 중인 경로가 있으면 가까운 끝(시작)으로 들어가 이어 붙인다', () => {
    startRouteAt('p0');
    createRouteFromTrail(TRAIL.id);

    expect(readRoute()).toEqual({
      nodeIds: ['p0', 'a1', 'a3'],
      legs: [toCoordinates(findShortestPath(GRAPH, 'p0', 'a1')!), toCoordinates(TRAIL.points)],
    });
  });

  it('끝 쪽이 더 가까우면 끝으로 들어가고 등산로 좌표를 뒤집는다', () => {
    startRouteAt('q0');
    createRouteFromTrail(TRAIL.id);

    expect(readRoute()).toEqual({
      nodeIds: ['q0', 'a3', 'a1'],
      legs: [toCoordinates(findShortestPath(GRAPH, 'q0', 'a3')!), toCoordinates([...TRAIL.points].reverse())],
    });
  });

  it('마지막 경유점이 이미 등산로 끝이면 반대쪽 끝만 넣는다', () => {
    startRouteAt('a3');
    createRouteFromTrail(TRAIL.id);

    expect(readRoute()).toEqual({ nodeIds: ['a3', 'a1'], legs: [toCoordinates([...TRAIL.points].reverse())] });
  });

  it('마지막 경유점이 등산로 시작이면 시작 쪽(같은 거리면 시작)으로 들어간다', () => {
    startRouteAt('a1');
    createRouteFromTrail(TRAIL.id);

    expect(readRoute()).toEqual({ nodeIds: ['a1', 'a3'], legs: [toCoordinates(TRAIL.points)] });
  });

  it('두 끝 모두 연결되지 않으면 경고 토스트', () => {
    startRouteAt('z1');
    createRouteFromTrail(TRAIL.id);

    expect(readRoute().nodeIds).toEqual(['z1']);
    expect(showToast).toHaveBeenCalledWith(ROUTE_DISCONNECTED_MESSAGE, ToastLevel.WARNING);
    expect(ROUTE_DISCONNECTED_MESSAGE).toBe('이전 경유점과 등산로로 연결되지 않는 지점입니다.');
  });

  it('마지막 경유점이 가져온 경로(노드 없음)면 이어서 편집할 수 없다고 알린다', () => {
    useRouteStore.setState({ waypoints: [{ nodeId: null, point: point(37.64) }], legs: [], sourcePath: null });
    createRouteFromTrail(TRAIL.id);

    expect(useRouteStore.getState().waypoints).toHaveLength(1);
    expect(showToast).toHaveBeenCalledWith(IMPORTED_ROUTE_APPEND_MESSAGE, ToastLevel.WARNING);
  });

  it('등산로 끝 노드가 그래프에 없으면 경로로 쓸 수 없다고 알린다', () => {
    createRouteFromTrail(ORPHAN.id);

    expect(useRouteStore.getState().waypoints).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(TRAIL_NOT_ROUTABLE_MESSAGE, ToastLevel.WARNING);
    expect(TRAIL_NOT_ROUTABLE_MESSAGE).toBe('이 등산로는 경로로 쓸 수 없습니다.');
  });

  it('경로 작성 상태가 아니고 산이 없으면 이 등산로 기준으로 산을 고른 뒤 경로를 만든다', () => {
    useExploreStore.getState().setMountain(null);
    useRouteStore.getState().setEditing(false);

    createRouteFromTrail(TRAIL.id);

    expect(selectMountain).toHaveBeenCalledWith(NEAR, { keepRoute: true, fly: false, protectPoints: TRAIL.points });
    expect(useRouteStore.getState().isEditing).toBe(true);
    expect(readRoute().nodeIds).toEqual(['a1', 'a3']);
    expect(useSelectionStore.getState().selected).toEqual({ type: ObjectType.TRAIL, id: TRAIL.id });
  });

  it('경로 작성 상태가 아니고 산을 찾지 못하면 토스트만 띄운다', () => {
    useExploreStore.getState().setMountain(null);
    useRouteStore.getState().setEditing(false);

    // 가까운산 정상에서 약 180 km 떨어진 등산로
    const far: Trail = { ...ORPHAN, id: 'way/9', points: [point(36.0, 128.5), point(36.001, 128.5)], nodeIds: ['f1', 'f2'] };
    const trails = [...ROUTED_TRAILS, far];

    useExploreStore.getState().setNetwork({ ...NETWORK, trails }, buildTrailGraph(trails), LoadState.IDLE);
    createRouteFromTrail(far.id);

    expect(selectMountain).not.toHaveBeenCalled();
    expect(useRouteStore.getState().isEditing).toBe(false);
    expect(useRouteStore.getState().waypoints).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE, ToastLevel.WARNING);
  });

  it('경로 작성 상태가 아니어도 산이 있으면 산을 다시 고르지 않고 경로 작성을 켠다', () => {
    useRouteStore.getState().setEditing(false);

    createRouteFromTrail(TRAIL.id);

    expect(selectMountain).not.toHaveBeenCalled();
    expect(useRouteStore.getState().isEditing).toBe(true);
    expect(readRoute().nodeIds).toEqual(['a1', 'a3']);
  });
});
