import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canUseFeature, resolveEntitlement } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { Mountain } from '@shared/model/Mountain';
import type { RouteStats } from '@shared/model/RouteStats';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { LoadState } from '@renderer/model/LoadState';
import { elevationSampler } from '@renderer/service/ElevationSampler';
import { escapeRouteCache } from '@renderer/service/EscapeRouteCache';
import { analyzeEscapeRoutes, resetEscapeRoutes } from '@renderer/service/EscapeRouteService';
import { PLUS_SUMMARY_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { useEscapeRouteStore } from '@renderer/state/EscapeRouteStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS } from '@renderer/ui/billing/SubscriptionDisplay';
import { TRAILS, createGraph, createRoute } from './EscapeRouteFixtures';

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

const NOW_MS = Date.parse('2026-12-08T03:00:00.000Z');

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

const STATS: RouteStats = {
  distance: 2224,
  ascent: 0,
  descent: 0,
  maxElevation: 300,
  minElevation: 300,
  averageGrade: 0,
  maxGrade: 0,
  durationSeconds: 1600,
};

/** 경로 분석이 끝난 상태로 경로를 둔다 (DEM 요청 없이) */
const placeRoute = (analysisState = LoadState.READY): void => {
  const { waypoints, legs } = createRoute(graph, ['m0', 'm10', 'm20']);
  const store = useRouteStore.getState();

  store.setGeometry({ waypoints, legs, sourcePath: null });
  store.setAnalysis(
    {
      profile: [
        { distance: 0, elevation: 300, point: waypoints[0]!.point },
        { distance: STATS.distance, elevation: 300, point: waypoints.at(-1)!.point },
      ],
      times: [],
      waypointDistances: [],
      stats: STATS,
      legStats: [STATS, STATS],
      maxSacScale: undefined,
      path: [],
      hasElevationFailed: false,
    },
    analysisState,
  );
};

const countSamplerCalls = (): number =>
  vi.mocked(elevationSampler.sampleElevations).mock.calls.length +
  vi.mocked(elevationSampler.sampleElevationValues).mock.calls.length;

describe('PaidFeature.ESCAPE_ROUTE — Plus 잠금 (F28-E)', () => {
  beforeEach(() => {
    useSubscriptionStore.getState().reset();
  });

  it('구독자·베타 개방에만 열리고, 무료·미로드는 잠긴다', () => {
    expect(PaidFeature.ESCAPE_ROUTE).toBe('ESCAPE_ROUTE');
    expect(canUseFeature(resolveEntitlement(null, NOW_MS, false), PaidFeature.ESCAPE_ROUTE)).toBe(false);
    expect(canUseFeature(resolveEntitlement(null, NOW_MS, true), PaidFeature.ESCAPE_ROUTE)).toBe(true);
    expect(selectCanUseFeature(PaidFeature.ESCAPE_ROUTE)(useSubscriptionStore.getState())).toBe(false);

    useSubscriptionStore.getState().setLoaded(null, NOW_MS, false);

    expect(selectCanUseFeature(PaidFeature.ESCAPE_ROUTE)(useSubscriptionStore.getState())).toBe(false);

    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);

    expect(selectCanUseFeature(PaidFeature.ESCAPE_ROUTE)(useSubscriptionStore.getState())).toBe(true);
  });

  it('잠금 라벨·설명과 Plus 요약 문구에 들어간다', () => {
    expect(PAID_FEATURE_LABELS[PaidFeature.ESCAPE_ROUTE]).toBe('탈출로 분석');
    expect(PAID_FEATURE_DESCRIPTIONS[PaidFeature.ESCAPE_ROUTE]).toContain('Trail Studio Plus');
    expect(PLUS_SUMMARY_MESSAGE).toContain('탈출로 분석');
  });
});

describe('잠기면 계산·DEM 요청 없음 (F28-E)', () => {
  beforeEach(() => {
    vi.mocked(elevationSampler.sampleElevations).mockClear();
    vi.mocked(elevationSampler.sampleElevationValues).mockClear();
    escapeRouteCache.nodeElevations.clear();
    escapeRouteCache.timings.clear();
    resetEscapeRoutes();
    useSubscriptionStore.getState().reset();
    useRouteStore.getState().resetRoute();
    useEscapeRouteStore.getState().reset();
    useExploreStore.getState().setMountain(MOUNTAIN);
    useExploreStore.getState().setNetwork(NETWORK, graph, LoadState.READY);
  });

  it('잠긴 계정: 탈출로를 계산하지 않고 고도 타일도 요청하지 않는다', async () => {
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, false);
    placeRoute();

    await analyzeEscapeRoutes();

    expect(countSamplerCalls()).toBe(0);
    expect(useEscapeRouteStore.getState()).toMatchObject({ status: LoadState.IDLE, routes: [], timings: [] });
  });

  it('구독 상태를 아직 모를 때(미로드)도 잠금으로 본다', async () => {
    placeRoute();

    await analyzeEscapeRoutes();

    expect(countSamplerCalls()).toBe(0);
    expect(useEscapeRouteStore.getState().routes).toEqual([]);
  });

  it('열린 계정: 하산 지점 고도와 탈출로 고도를 받아 계산한다 (둘 다 빠진 값을 null로 받는 API)', async () => {
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);
    placeRoute();

    await analyzeEscapeRoutes();

    expect(vi.mocked(elevationSampler.sampleElevationValues)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(elevationSampler.sampleElevations)).not.toHaveBeenCalled();
    expect(useEscapeRouteStore.getState().status).toBe(LoadState.READY);
    expect(useEscapeRouteStore.getState().routes.map((escape) => escape.checkpoint.nodeId)).toEqual([
      'm4',
      'm9',
      'm10',
      'm13',
      'm18',
    ]);
  });

  it('열려 있다가 잠기면 이전 결과를 지운다', async () => {
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);
    placeRoute();
    await analyzeEscapeRoutes();
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, false);
    await analyzeEscapeRoutes();

    expect(useEscapeRouteStore.getState()).toMatchObject({ status: LoadState.IDLE, routes: [], selectedKey: null });
  });

  it('열려 있어도 경로 분석이 끝나지 않았으면(분석 중) 계산하지 않는다', async () => {
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);
    placeRoute(LoadState.LOADING);

    await analyzeEscapeRoutes();

    expect(countSamplerCalls()).toBe(0);
    expect(useEscapeRouteStore.getState()).toMatchObject({ status: LoadState.IDLE, routes: [] });
  });

  it('그래프 밖 경로(가져온 GPX)는 계산하지 않는다', async () => {
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);
    placeRoute();

    const { waypoints, legs } = useRouteStore.getState();

    useRouteStore.getState().setGeometry({
      waypoints: waypoints.map((waypoint) => ({ nodeId: null, point: waypoint.point })),
      legs,
      sourcePath: null,
    });

    await analyzeEscapeRoutes();

    expect(countSamplerCalls()).toBe(0);
    expect(useEscapeRouteStore.getState().routes).toEqual([]);
  });

  it('resetEscapeRoutes는 결과·선택을 지운다', async () => {
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);
    placeRoute();
    await analyzeEscapeRoutes();
    useEscapeRouteStore.getState().setSelectedKey(useEscapeRouteStore.getState().routes[0]?.checkpoint.nodeId ?? null);

    resetEscapeRoutes();

    expect(useEscapeRouteStore.getState()).toMatchObject({ status: LoadState.IDLE, routes: [], selectedKey: null });
  });
});
