import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { Mountain } from '@shared/model/Mountain';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildTrailGraph } from '@shared/domain/route/TrailGraph';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { getMap } from '@renderer/map/MapRegistry';
import { selectMountain } from '@renderer/service/MountainService';
import {
  ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE,
  ROUTE_MOUNTAIN_SEARCH_METERS,
  pickRouteMountain,
} from '@renderer/service/RouteMountainPicker';
import { ROUTE_GRAPH_LOADING_MESSAGE, ROUTE_NEEDS_MOUNTAIN_MESSAGE, setEditing } from '@renderer/service/RouteService';
import { selectCanEditRoute, selectCanStartRoute, useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';

const mountains = vi.hoisted(() => ({
  near: { id: 'mt-near', name: '가까운산', region: '서울', elevation: 700, summit: { lng: 127.05, lat: 37.65 } },
  north: { id: 'mt-north', name: '북쪽산', region: '경기', elevation: 900, summit: { lng: 127.05, lat: 37.8 } },
}));

vi.mock('@renderer/data/Mountains', () => ({ MOUNTAINS: [mountains.near, mountains.north] }));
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

  const { useRouteStore: routeStore } = await import('@renderer/state/RouteStore');

  // 실제 selectMountain처럼 산을 고르고 선택을 산으로 바꾸며, keepRoute가 아니면 경로를 비운다
  return {
    selectMountain: vi.fn(async (mountain: Mountain, options: { keepRoute?: boolean } = {}) => {
      exploreStore.getState().setMountain(mountain);
      selectionStore.getState().select({ type: objectType.MOUNTAIN, id: mountain.id });

      if (!options.keepRoute) {
        routeStore.getState().resetRoute();
      }
    }),
  };
});

const NEAR: Mountain = mountains.near;
const NORTH: Mountain = mountains.north;

/** 북쪽산 정상 바로 옆 등산로 */
const NORTH_TRAIL: Trail = {
  id: 'way/10',
  kind: TrailKind.PATH,
  points: [
    { lng: 127.05, lat: 37.801 },
    { lng: 127.051, lat: 37.802 },
  ],
  nodeIds: ['n10', 'n11'],
};

/** 가까운산 정상 바로 옆 등산로 */
const NEAR_TRAIL: Trail = {
  id: 'way/20',
  kind: TrailKind.PATH,
  points: [
    { lng: 127.05, lat: 37.651 },
    { lng: 127.051, lat: 37.652 },
  ],
  nodeIds: ['n20', 'n21'],
};

const NORTH_POI: Poi = { id: 'node/30', kind: PoiKind.PEAK, name: '북쪽봉', point: { lng: 127.051, lat: 37.801 } };

const NETWORK: TrailNetwork = {
  bounds: { south: 37.6, west: 127.0, north: 37.9, east: 127.1 },
  trails: [NORTH_TRAIL, NEAR_TRAIL],
  pois: [NORTH_POI],
  fetchedAt: '2026-12-08T00:00:00.000Z',
};

const mockMapCenter = (lng: number, lat: number): void => {
  vi.mocked(getMap).mockReturnValue({ getCenter: () => ({ lng, lat }) } as unknown as MaplibreMap);
};

/** 화면 영역 등산로만 받은 상태 (산 선택 없음 — F24) */
const loadViewportOnlyNetwork = (): void => {
  useExploreStore.getState().setNetwork(NETWORK, buildTrailGraph(NETWORK.trails), LoadState.IDLE);
};

describe('경로 작성 시작 가능 조건 (F26)', () => {
  beforeEach(() => {
    useExploreStore.getState().resetExplore();
  });

  it('산을 고르지 않아도 그래프 노드가 있으면 시작할 수 있다', () => {
    loadViewportOnlyNetwork();

    expect(selectCanStartRoute(useExploreStore.getState())).toBe(true);
    expect(selectCanEditRoute(useExploreStore.getState())).toBe(false);
  });

  it('그래프가 없거나 비었으면 시작할 수 없다', () => {
    expect(selectCanStartRoute(useExploreStore.getState())).toBe(false);

    useExploreStore.getState().setMountain(NEAR);
    useExploreStore.getState().setNetwork({ ...NETWORK, trails: [] }, buildTrailGraph([]), LoadState.READY);

    expect(selectCanStartRoute(useExploreStore.getState())).toBe(false);
  });
});

describe('pickRouteMountain (F26)', () => {
  it('검색 반경 상수는 10 km다', () => {
    expect(ROUTE_MOUNTAIN_SEARCH_METERS).toBe(10_000);
  });

  it('대상이 있으면 대상의 상위 산이다 (화면 중심보다 우선)', () => {
    const target = { id: NORTH_TRAIL.id, points: NORTH_TRAIL.points };

    expect(pickRouteMountain(target, NEAR.summit, [NEAR, NORTH])).toBe(NORTH);
  });

  it('대상의 상위 산이 5 km 안에 없으면 화면 중심 기준(10 km)으로 찾는다', () => {
    // 두 산 모두 약 8.3 km — 상위 산(5 km)은 없다
    const target = { points: [{ lng: 127.05, lat: 37.725 }] };

    expect(pickRouteMountain(target, { lng: 127.05, lat: 37.72 }, [NEAR, NORTH])).toBe(NEAR);
    expect(pickRouteMountain(target, { lng: 128.5, lat: 36.0 }, [NEAR, NORTH])).toBeNull();
    expect(pickRouteMountain(target, null, [NEAR, NORTH])).toBeNull();
  });

  it('대상이 없으면 화면 중심에서 10 km 이내 가장 가까운 산이다', () => {
    // 가까운산 약 7.8 km, 북쪽산 약 8.9 km
    expect(pickRouteMountain(null, { lng: 127.05, lat: 37.72 }, [NEAR, NORTH])).toBe(NEAR);
  });

  it('화면 중심 10 km 안에 산이 없거나 중심을 모르면 null이다', () => {
    expect(pickRouteMountain(null, { lng: 128.5, lat: 36.0 }, [NEAR, NORTH])).toBeNull();
    expect(pickRouteMountain(null, null, [NEAR, NORTH])).toBeNull();
  });
});

describe('산 없이 경로 작성 켜기 — 자동 산 선택 (F26)', () => {
  beforeEach(() => {
    vi.mocked(showToast).mockClear();
    vi.mocked(selectMountain).mockClear();
    vi.mocked(getMap).mockReturnValue(null);
    useExploreStore.getState().resetExplore();
    useRouteStore.getState().resetRoute();
    useRouteStore.getState().setEditing(false);
    useSelectionStore.getState().select(null);
  });

  it('고른 등산로의 상위 산을 골라 경로 작성을 켜고 등산로 선택을 되돌린다', () => {
    loadViewportOnlyNetwork();
    mockMapCenter(NEAR.summit.lng, NEAR.summit.lat);
    useSelectionStore.getState().select({ type: ObjectType.TRAIL, id: NORTH_TRAIL.id });

    setEditing(true);

    expect(selectMountain).toHaveBeenCalledWith(NORTH, { keepRoute: true, fly: false, protectPoints: NORTH_TRAIL.points });
    expect(useExploreStore.getState().mountain).toBe(NORTH);
    expect(useSelectionStore.getState().selected).toEqual({ type: ObjectType.TRAIL, id: NORTH_TRAIL.id });
    expect(useRouteStore.getState().isEditing).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('고른 POI의 상위 산을 고르고 POI 선택을 되돌린다', () => {
    loadViewportOnlyNetwork();
    useSelectionStore.getState().select({ type: ObjectType.PEAK, id: NORTH_POI.id });

    setEditing(true);

    expect(selectMountain).toHaveBeenCalledWith(NORTH, {
      keepRoute: true,
      fly: false,
      protectPoints: [NORTH_POI.point],
    });
    expect(useSelectionStore.getState().selected).toEqual({ type: ObjectType.PEAK, id: NORTH_POI.id });
    expect(useRouteStore.getState().isEditing).toBe(true);
  });

  it('고른 객체가 없으면 지도 화면 중심에서 가장 가까운 산을 고른다', () => {
    loadViewportOnlyNetwork();
    mockMapCenter(127.05, 37.72);

    setEditing(true);

    expect(selectMountain).toHaveBeenCalledWith(NEAR, { keepRoute: true, fly: false, protectPoints: [] });
    expect(useRouteStore.getState().isEditing).toBe(true);
  });

  it('고른 등산로의 상위 산이 없으면 화면 중심 기준으로 산을 고르고 등산로 칸을 보호한다', () => {
    const farTrail: Trail = { ...NEAR_TRAIL, id: 'way/40', points: [{ lng: 127.05, lat: 37.725 }, { lng: 127.051, lat: 37.726 }], nodeIds: ['n40', 'n41'] };
    const trails = [...NETWORK.trails, farTrail];

    useExploreStore.getState().setNetwork({ ...NETWORK, trails }, buildTrailGraph(trails), LoadState.IDLE);
    mockMapCenter(127.05, 37.72);
    useSelectionStore.getState().select({ type: ObjectType.TRAIL, id: farTrail.id });

    setEditing(true);

    expect(selectMountain).toHaveBeenCalledWith(NEAR, { keepRoute: true, fly: false, protectPoints: farTrail.points });
    expect(useSelectionStore.getState().selected).toEqual({ type: ObjectType.TRAIL, id: farTrail.id });
    expect(useRouteStore.getState().isEditing).toBe(true);
  });

  it('작성 중인 경로를 유지한다 (keepRoute — 목은 keepRoute가 아니면 경로를 비운다)', () => {
    loadViewportOnlyNetwork();
    mockMapCenter(127.05, 37.72);
    useRouteStore.setState({ waypoints: [{ nodeId: 'n20', point: NEAR_TRAIL.points[0]! }], legs: [], sourcePath: null });

    setEditing(true);

    expect(vi.mocked(selectMountain).mock.calls[0]?.[1]?.keepRoute).toBe(true);
    expect(useRouteStore.getState().waypoints).toHaveLength(1);
  });

  it('산을 고른 뒤에도 그래프가 비면 불러오는 중이라고 알린다', () => {
    loadViewportOnlyNetwork();
    mockMapCenter(127.05, 37.72);
    vi.mocked(selectMountain).mockImplementationOnce(async (mountain) => {
      useExploreStore.getState().setMountain(mountain);
      useExploreStore.getState().setNetwork(null, null, LoadState.LOADING);
    });

    setEditing(true);

    expect(useRouteStore.getState().isEditing).toBe(false);
    expect(showToast).toHaveBeenCalledWith(ROUTE_GRAPH_LOADING_MESSAGE, ToastLevel.WARNING);
    expect(ROUTE_GRAPH_LOADING_MESSAGE).toBe('등산로를 불러오는 중입니다. 잠시 후 다시 시도하세요.');
  });

  it('근처에 산이 없으면 경고 토스트만 띄운다', () => {
    loadViewportOnlyNetwork();
    mockMapCenter(128.5, 36.0);

    setEditing(true);

    expect(selectMountain).not.toHaveBeenCalled();
    expect(useRouteStore.getState().isEditing).toBe(false);
    expect(showToast).toHaveBeenCalledWith(ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE, ToastLevel.WARNING);
    expect(ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE).toBe('근처에서 산을 찾지 못했습니다. 산을 먼저 선택하세요.');
  });

  it('그래프가 아예 없으면 기존 안내를 띄운다', () => {
    mockMapCenter(127.05, 37.72);

    setEditing(true);

    expect(selectMountain).not.toHaveBeenCalled();
    expect(useRouteStore.getState().isEditing).toBe(false);
    expect(showToast).toHaveBeenCalledWith(ROUTE_NEEDS_MOUNTAIN_MESSAGE, ToastLevel.WARNING);
  });

  it('이미 산을 골랐으면 산을 다시 고르지 않는다', () => {
    useExploreStore.getState().setMountain(NEAR);
    loadViewportOnlyNetwork();
    useSelectionStore.getState().select({ type: ObjectType.TRAIL, id: NORTH_TRAIL.id });

    setEditing(true);

    expect(selectMountain).not.toHaveBeenCalled();
    expect(useRouteStore.getState().isEditing).toBe(true);
  });
});
