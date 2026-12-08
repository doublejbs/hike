import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mountain } from '@shared/model/Mountain';
import { SacScale } from '@shared/model/SacScale';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildTrailGraph } from '@shared/domain/route/TrailGraph';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { elevationSampler } from '@renderer/service/ElevationSampler';
import { ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE } from '@renderer/service/RouteMountainPicker';
import { ROUTE_NEEDS_MOUNTAIN_MESSAGE, addWaypointAt, analyzeRoute, setEditing } from '@renderer/service/RouteService';
import { selectCanEditRoute, selectTrailSourceState, useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { showToast } from '@renderer/state/ToastStore';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: { sampleElevations: vi.fn() },
}));

const MOUNTAIN: Mountain = {
  id: 'bukhansan',
  name: '북한산',
  region: '서울',
  elevation: 836,
  summit: { lng: 127.05, lat: 37.65 },
};

const TRAIL: Trail = {
  id: 'way/1',
  kind: TrailKind.PATH,
  sacScale: SacScale.DEMANDING_MOUNTAIN_HIKING,
  points: [
    { lng: 127.05, lat: 37.65 },
    { lng: 127.051, lat: 37.651 },
  ],
  nodeIds: ['n1', 'n2'],
};

const NETWORK: TrailNetwork = {
  bounds: { south: 37.6, west: 127.0, north: 37.7, east: 127.1 },
  trails: [TRAIL],
  pois: [],
  fetchedAt: '2026-12-08T00:00:00.000Z',
};

/** 화면 영역 등산로만 받은 상태 (산 선택 없음 — F24) */
const loadViewportOnlyNetwork = (): void => {
  useExploreStore.getState().setNetwork(NETWORK, buildTrailGraph(NETWORK.trails), LoadState.IDLE);
};

describe('경로 작성 진입 조건 — 산 선택 필요 (F24·F26)', () => {
  beforeEach(() => {
    vi.mocked(showToast).mockClear();
    vi.mocked(elevationSampler.sampleElevations).mockImplementation(async (points) => ({
      elevations: points.map(() => 100),
      missingCount: 0,
    }));
    useExploreStore.getState().resetExplore();
    useRouteStore.getState().resetRoute();
  });

  it('산을 고르지 않았고 근처 산도 찾지 못하면 등산로 그래프가 있어도 경로 작성을 켜지 않는다 (F26)', () => {
    loadViewportOnlyNetwork();

    expect(selectCanEditRoute(useExploreStore.getState())).toBe(false);

    // 지도가 없어 화면 중심을 모르고 고른 객체도 없다 — 자동으로 고를 산이 없다
    setEditing(true);

    expect(useRouteStore.getState().isEditing).toBe(false);
    expect(showToast).toHaveBeenCalledWith(ROUTE_MOUNTAIN_NOT_FOUND_MESSAGE, ToastLevel.WARNING);
  });

  it('산을 고르지 않았으면 지도를 클릭해도 경유점을 추가하지 않는다', () => {
    loadViewportOnlyNetwork();
    addWaypointAt({ lng: 127.05, lat: 37.65 });

    expect(useRouteStore.getState().waypoints).toEqual([]);
    expect(showToast).toHaveBeenCalledWith(ROUTE_NEEDS_MOUNTAIN_MESSAGE, ToastLevel.WARNING);
  });

  it('산을 고르고 그래프가 있으면 경로 작성을 켜고 경유점을 추가한다', () => {
    useExploreStore.getState().setMountain(MOUNTAIN);
    loadViewportOnlyNetwork();

    expect(selectCanEditRoute(useExploreStore.getState())).toBe(true);

    setEditing(true);
    addWaypointAt({ lng: 127.05, lat: 37.65 });

    expect(useRouteStore.getState().isEditing).toBe(true);
    expect(useRouteStore.getState().waypoints).toHaveLength(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('경로 작성 끄기는 언제나 된다', () => {
    useRouteStore.getState().setEditing(true);
    setEditing(false);

    expect(useRouteStore.getState().isEditing).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('경로 sac_scale — 산 영역 네트워크가 준비됐을 때만 (F24)', () => {
  beforeEach(() => {
    useExploreStore.getState().resetExplore();
    useRouteStore.getState().resetRoute();
    useRouteStore.setState({
      waypoints: [
        { point: TRAIL.points[0]!, nodeId: 'n1' },
        { point: TRAIL.points[1]!, nodeId: 'n2' },
      ],
      legs: [TRAIL.points],
      sourcePath: null,
    });
  });

  it('산 영역을 받는 중(화면 영역 등산로만 있음)이면 maxSacScale을 계산하지 않는다', async () => {
    useExploreStore.getState().setNetwork(NETWORK, buildTrailGraph(NETWORK.trails), LoadState.LOADING);
    await analyzeRoute();

    expect(useRouteStore.getState().maxSacScale).toBeUndefined();
  });

  it('산 영역 조회가 실패하면 maxSacScale을 계산하지 않는다', async () => {
    useExploreStore.getState().setNetwork(NETWORK, buildTrailGraph(NETWORK.trails), LoadState.ERROR);
    await analyzeRoute();

    expect(useRouteStore.getState().maxSacScale).toBeUndefined();
  });

  it('산 영역 네트워크가 준비되면 계산한다', async () => {
    useExploreStore.getState().setNetwork(NETWORK, buildTrailGraph(NETWORK.trails), LoadState.READY);
    await analyzeRoute();

    expect(useRouteStore.getState().maxSacScale).toBe(SacScale.DEMANDING_MOUNTAIN_HIKING);
  });
});

describe('상태 바 OSM 표시 (F24)', () => {
  it('산 영역 조회가 없으면(IDLE) 화면 영역 조회 상태를 보여 준다', () => {
    const state = useExploreStore.getState();

    expect(selectTrailSourceState({ ...state, networkState: LoadState.IDLE, viewportTrailState: LoadState.LOADING })).toBe(
      LoadState.LOADING,
    );
    expect(selectTrailSourceState({ ...state, networkState: LoadState.IDLE, viewportTrailState: LoadState.ERROR })).toBe(
      LoadState.ERROR,
    );
  });

  it('산 영역 조회 상태가 있으면 그것을 보여 준다', () => {
    const state = useExploreStore.getState();

    expect(selectTrailSourceState({ ...state, networkState: LoadState.READY, viewportTrailState: LoadState.ERROR })).toBe(
      LoadState.READY,
    );
  });
});
