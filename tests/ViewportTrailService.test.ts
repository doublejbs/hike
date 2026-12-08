import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { listTrailTileCellKeys } from '@shared/domain/trailtile/TrailTileFormat';
import { resetUserData } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import type { ViewportTrailService, ViewportTrailViewport } from '@renderer/service/ViewportTrailService';
import {
  VIEWPORT_TRAIL_DEBOUNCE_MS,
  VIEWPORT_TRAIL_FAILURE_MESSAGE,
  VIEWPORT_TRAIL_FLUSH_MS,
  createViewportTrailService,
} from '@renderer/service/ViewportTrailService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { showToast } from '@renderer/state/ToastStore';
import { flushPromises } from './CloudFakes';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));

/** 칸 1270_376·1271_376 (서울 북쪽) */
const VIEW_A: ViewportTrailViewport = { bounds: { south: 37.61, west: 127.01, north: 37.69, east: 127.19 }, zoom: 12 };
/** VIEW_A 안쪽 (같은 칸) */
const VIEW_A_INNER: ViewportTrailViewport = { bounds: { south: 37.62, west: 127.02, north: 37.68, east: 127.18 }, zoom: 13 };
/** 칸 1290_351 (부산) */
const VIEW_B: ViewportTrailViewport = { bounds: { south: 35.11, west: 129.01, north: 35.19, east: 129.09 }, zoom: 12 };
/** 칸 1280_360 (대구) */
const VIEW_C: ViewportTrailViewport = { bounds: { south: 36.01, west: 128.01, north: 36.09, east: 128.09 }, zoom: 12 };

const createTrail = (id: string, lng: number, lat: number): Trail => ({
  id,
  kind: TrailKind.PATH,
  points: [
    { lng, lat },
    { lng: lng + 0.001, lat: lat + 0.001 },
  ],
  nodeIds: [`${id}:a`, `${id}:b`],
});

const createNetwork = (
  bounds: BoundingBox,
  trails: Trail[],
  poiIds: string[] = [],
  fetchedAt = '2026-12-08T00:00:00.000Z',
): TrailNetwork => ({
  bounds,
  trails,
  pois: poiIds.map((id) => ({ id, kind: PoiKind.PEAK, point: trails[0]?.points[0] ?? { lng: 0, lat: 0 } })),
  fetchedAt,
});

interface Deferred {
  bounds: BoundingBox;
  resolve: (network: TrailNetwork) => void;
  reject: (error: Error) => void;
}

interface SetupOptions {
  routePoints?: GeoPoint[];
  maxCells?: number;
  hasTrailTiles?: boolean;
}

const setup = (options: SetupOptions = {}) => {
  const requests: Deferred[] = [];
  let isFlythroughActive = false;
  let routePoints = options.routePoints ?? [];
  const flythroughEndHandlers: (() => void)[] = [];
  const fetchTrailNetwork = vi.fn(
    async (bounds: BoundingBox) =>
      new Promise<TrailNetwork>((resolve, reject) => {
        requests.push({ bounds, resolve, reject });
      }),
  );
  const service: ViewportTrailService = createViewportTrailService({
    fetchTrailNetwork,
    isFlythroughActive: () => isFlythroughActive,
    onFlythroughEnd: (handler) => {
      flythroughEndHandlers.push(handler);

      return () => {
        flythroughEndHandlers.splice(flythroughEndHandlers.indexOf(handler), 1);
      };
    },
    hasTrailTiles: () => options.hasTrailTiles ?? true,
    getRoutePoints: () => routePoints,
    maxCells: options.maxCells,
  });

  return {
    service,
    fetchTrailNetwork,
    requests,
    setFlythrough: (value: boolean) => {
      isFlythroughActive = value;
    },
    /** 가상 등산이 끝났다고 알린다 (FlythroughStore isActive true→false) */
    endFlythrough: () => {
      isFlythroughActive = false;

      for (const handler of [...flythroughEndHandlers]) {
        handler();
      }
    },
    setRoutePoints: (points: GeoPoint[]) => {
      routePoints = points;
    },
    /** 디바운스를 넘기고 요청이 나갈 때까지 */
    settle: async () => {
      await vi.advanceTimersByTimeAsync(VIEWPORT_TRAIL_DEBOUNCE_MS);
      await flushPromises();
    },
  };
};

const trailIds = () => useExploreStore.getState().network?.trails.map((trail) => trail.id) ?? [];

/** 탐색 네트워크가 바뀐 횟수 (합친 네트워크·그래프 재구성 횟수) */
const countNetworkPublishes = () => {
  let count = 0;
  const unsubscribe = useExploreStore.subscribe((state, previous) => {
    if (state.network !== previous.network) {
      count += 1;
    }
  });

  return { read: () => count, unsubscribe };
};

describe('화면 영역 등산로 서비스 (F24)', () => {
  let services: ViewportTrailService[] = [];

  const track = <T extends { service: ViewportTrailService }>(context: T): T => {
    services.push(context.service);

    return context;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(showToast).mockClear();
    useExploreStore.getState().resetExplore();
  });

  afterEach(() => {
    for (const service of services) {
      service.dispose();
    }

    services = [];
    vi.useRealTimers();
  });

  it('지도 이동이 멈춘 뒤 0.6초 디바운스로 한 번만 조회한다', async () => {
    const { service, fetchTrailNetwork } = track(setup());

    service.updateViewport(VIEW_B);
    await vi.advanceTimersByTimeAsync(VIEWPORT_TRAIL_DEBOUNCE_MS - 100);
    service.updateViewport(VIEW_A);
    await vi.advanceTimersByTimeAsync(VIEWPORT_TRAIL_DEBOUNCE_MS - 1);

    expect(fetchTrailNetwork).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(fetchTrailNetwork).toHaveBeenCalledTimes(1);
    expect(listTrailTileCellKeys(fetchTrailNetwork.mock.calls[0]![0])).toEqual(['1270_376', '1271_376']);
  });

  it('산 선택 없이도 네트워크·그래프가 채워지고 networkState는 그대로 둔다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();

    expect(useExploreStore.getState().viewportTrailState).toBe(LoadState.LOADING);
    expect(useExploreStore.getState().networkState).toBe(LoadState.IDLE);

    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/1', 127.05, 37.65)], ['node/1']));
    await flushPromises();

    const state = useExploreStore.getState();

    expect(state.mountain).toBeNull();
    expect(trailIds()).toEqual(['way/1']);
    expect(state.network?.pois.map((poi) => poi.id)).toEqual(['node/1']);
    expect(state.graph?.nodes.size).toBeGreaterThan(0);
    expect(state.networkState).toBe(LoadState.IDLE);
    expect(state.viewportTrailState).toBe(LoadState.READY);
  });

  it('이미 받았거나 받는 중인 칸만으로 덮이면 다시 요청하지 않는다', async () => {
    const { service, fetchTrailNetwork, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    // 응답 전에 같은 칸 안에서 움직여도 요청하지 않는다
    service.updateViewport(VIEW_A_INNER);
    await settle();

    expect(fetchTrailNetwork).toHaveBeenCalledTimes(1);

    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/1', 127.05, 37.65)]));
    await flushPromises();
    service.updateViewport(VIEW_A);
    await settle();

    expect(fetchTrailNetwork).toHaveBeenCalledTimes(1);
  });

  it('줌 11 미만·국외에서는 새로 받지 않고 이미 받은 등산로는 지우지 않는다', async () => {
    const { service, fetchTrailNetwork, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/1', 127.05, 37.65)]));
    await flushPromises();

    service.updateViewport({ ...VIEW_B, zoom: 10.5 });
    await settle();
    service.updateViewport({ bounds: { south: 35.6, west: 138.6, north: 35.7, east: 138.7 }, zoom: 13 });
    await settle();

    expect(fetchTrailNetwork).toHaveBeenCalledTimes(1);
    expect(trailIds()).toEqual(['way/1']);
  });

  it('화면만 움직였으면 늦게 온 이전 응답도 합친다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    service.updateViewport(VIEW_B);
    await settle();

    expect(requests).toHaveLength(2);

    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();

    expect(useExploreStore.getState().viewportTrailState).toBe(LoadState.LOADING);

    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();

    expect(trailIds()).toEqual(['way/b', 'way/a']);
    expect(useExploreStore.getState().viewportTrailState).toBe(LoadState.READY);
  });

  it('산을 바꾼 뒤 도착한 이전 응답은 버리고, 산 영역과 화면 영역을 id 중복 없이 합친다', async () => {
    const { service, requests, settle } = track(setup());
    const seedBounds = { south: 35.11, west: 129.0, north: 35.19, east: 129.1 };

    service.updateViewport(VIEW_A);
    await settle();
    service.beginMountainSeed(seedBounds);

    expect(useExploreStore.getState().networkState).toBe(LoadState.LOADING);

    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/stale', 127.05, 37.65)]));
    await flushPromises();

    expect(trailIds()).toEqual([]);

    // 산 선택 뒤 같은 화면을 다시 받는다 (버린 요청이 덮던 칸)
    await settle();

    expect(requests).toHaveLength(2);

    service.applyMountainSeed(
      createNetwork(seedBounds, [createTrail('way/seed', 129.05, 35.15), createTrail('way/shared', 127.06, 37.66)]),
    );
    requests[1]!.resolve(
      createNetwork(requests[1]!.bounds, [createTrail('way/shared', 127.06, 37.66), createTrail('way/view', 127.05, 37.65)]),
    );
    await flushPromises();

    expect(trailIds()).toEqual(['way/seed', 'way/shared', 'way/view']);
    expect(useExploreStore.getState().networkState).toBe(LoadState.READY);
  });

  it('산을 바꾸면 현재 화면 안 칸만 남기고 나머지 화면 영역 칸은 버린다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_B);
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();
    service.updateViewport(VIEW_A);
    await settle();
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();

    expect(trailIds()).toEqual(['way/b', 'way/a']);

    service.beginMountainSeed({ south: 36.0, west: 128.0, north: 36.08, east: 128.1 });

    expect(trailIds()).toEqual(['way/a']);
    expect(service.listLoadedCellKeys().sort()).toEqual(['1270_376', '1271_376']);
  });

  it('사용자 데이터가 초기화되면 진행 중인 응답을 버리고 같은 화면을 다시 받는다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    resetUserData();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/stale', 127.05, 37.65)]));
    await flushPromises();

    expect(useExploreStore.getState().network).toBeNull();

    await settle();

    expect(requests).toHaveLength(2);
    expect(service.listLoadedCellKeys()).toEqual([]);
  });

  it('실패 토스트는 연속 실패 중 한 번만, 성공하면 다시 알린다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    requests[0]!.reject(new Error('타일 서버 오류'));
    await flushPromises();
    service.updateViewport(VIEW_A_INNER);
    await settle();
    requests[1]!.reject(new Error('타일 서버 오류'));
    await flushPromises();

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(VIEWPORT_TRAIL_FAILURE_MESSAGE, ToastLevel.WARNING);
    expect(useExploreStore.getState().viewportTrailState).toBe(LoadState.ERROR);
    expect(useExploreStore.getState().networkState).toBe(LoadState.IDLE);

    // 실패한 칸은 다시 요청하고, 성공 뒤 다시 실패하면 또 알린다
    service.updateViewport(VIEW_A);
    await settle();
    requests[2]!.resolve(createNetwork(requests[2]!.bounds, []));
    await flushPromises();
    service.updateViewport(VIEW_B);
    await settle();
    requests[3]!.reject(new Error('타일 서버 오류'));
    await flushPromises();

    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it('가상 등산 중에는 조회하지 않는다', async () => {
    const { service, fetchTrailNetwork, settle, setFlythrough } = track(setup());

    setFlythrough(true);
    service.updateViewport(VIEW_A);
    await settle();

    expect(fetchTrailNetwork).not.toHaveBeenCalled();

    // 예약한 뒤 가상 등산이 시작돼도 조회하지 않는다
    setFlythrough(false);
    service.updateViewport(VIEW_A);
    setFlythrough(true);
    await settle();

    expect(fetchTrailNetwork).not.toHaveBeenCalled();
  });

  it('한도를 넘으면 현재 화면·경로가 지나는 칸을 남기고 오래된 칸부터 버린다', async () => {
    const routePoint = { lng: 127.05, lat: 37.65 };
    const { service, requests, settle } = track(setup({ routePoints: [routePoint], maxCells: 2 }));
    const views: ViewportTrailViewport[] = [
      // 1270_376 (경로가 지난다)
      { bounds: { south: 37.61, west: 127.01, north: 37.69, east: 127.09 }, zoom: 12 },
      // 1290_351
      VIEW_B,
      // 1280_360
      { bounds: { south: 36.01, west: 128.01, north: 36.09, east: 128.09 }, zoom: 12 },
      // 1260_355
      { bounds: { south: 35.51, west: 126.01, north: 35.59, east: 126.09 }, zoom: 12 },
    ];
    const trails = [
      createTrail('way/route', 127.05, 37.65),
      createTrail('way/busan', 129.05, 35.15),
      createTrail('way/daegu', 128.05, 36.05),
      createTrail('way/jeonju', 126.05, 35.55),
    ];

    for (const [index, view] of views.entries()) {
      service.updateViewport(view);
      await settle();
      requests[index]!.resolve(createNetwork(requests[index]!.bounds, [trails[index]!]));
      await flushPromises();
    }

    expect(service.listLoadedCellKeys().sort()).toEqual(['1260_355', '1270_376']);
    expect(trailIds()).toEqual(['way/route', 'way/jeonju']);
  });
  it('동시에 도착한 응답은 한 번만 합쳐 네트워크·그래프를 다시 만든다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    service.updateViewport(VIEW_B);
    await settle();

    const publishes = countNetworkPublishes();

    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();

    expect(publishes.read()).toBe(1);
    expect(trailIds()).toEqual(['way/a', 'way/b']);
    publishes.unsubscribe();
  });

  it('응답이 따로 도착해도 모아 두는 동안 온 것은 한 번에 반영하고, 남은 요청을 기다리지 않고 반영한다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    service.updateViewport(VIEW_B);
    await settle();
    service.updateViewport(VIEW_C);
    await settle();

    const publishes = countNetworkPublishes();

    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(VIEWPORT_TRAIL_FLUSH_MS / 2);
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();

    expect(publishes.read()).toBe(0);

    await vi.advanceTimersByTimeAsync(VIEWPORT_TRAIL_FLUSH_MS);

    // 세 번째 요청은 아직 받는 중이지만 앞의 두 응답은 한 번에 반영한다
    expect(publishes.read()).toBe(1);
    expect(trailIds()).toEqual(['way/a', 'way/b']);
    expect(useExploreStore.getState().viewportTrailState).toBe(LoadState.LOADING);
    publishes.unsubscribe();
  });

  it('fetchedAt은 반영 시각이 아니라 가장 늦게 받은 응답 시각', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    service.updateViewport(VIEW_B);
    await settle();
    requests[0]!.resolve(
      createNetwork(requests[0]!.bounds, [createTrail('way/a', 127.05, 37.65)], [], '2026-12-05T00:00:00.000Z'),
    );
    requests[1]!.resolve(
      createNetwork(requests[1]!.bounds, [createTrail('way/b', 129.05, 35.15)], [], '2026-12-01T00:00:00.000Z'),
    );
    await flushPromises();

    expect(useExploreStore.getState().network?.fetchedAt).toBe('2026-12-05T00:00:00.000Z');
  });

  it('가상 등산이 끝나면 마지막 화면으로 다시 예약한다', async () => {
    const { service, fetchTrailNetwork, settle, setFlythrough, endFlythrough } = track(setup());

    setFlythrough(true);
    service.updateViewport(VIEW_A);
    await settle();

    expect(fetchTrailNetwork).not.toHaveBeenCalled();

    endFlythrough();
    await settle();

    expect(fetchTrailNetwork).toHaveBeenCalledTimes(1);
    expect(listTrailTileCellKeys(fetchTrailNetwork.mock.calls[0]![0])).toEqual(['1270_376', '1271_376']);
  });

  it('등산로 타일 주소가 없으면(모두 공용 Overpass) 화면 영역 조회를 하지 않는다', async () => {
    const { service, fetchTrailNetwork, settle } = track(setup({ hasTrailTiles: false }));

    service.updateViewport(VIEW_A);
    await settle();

    expect(fetchTrailNetwork).not.toHaveBeenCalled();
  });

  it('받지 않은 칸 요청 상자의 중심이 국내 범위 밖이면 요청하지 않는다', async () => {
    const { service, fetchTrailNetwork, requests, settle } = track(setup());

    // 칸 1245_373·1246_373 (중심 124.6° — 범위 안)
    service.updateViewport({ bounds: { south: 37.31, west: 124.51, north: 37.39, east: 124.69 }, zoom: 12 });
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, []));
    await flushPromises();

    // 화면 중심 124.515°는 범위 안이지만 남은 칸 1244_373의 요청 상자 중심(124.45°)은 범위 밖
    service.updateViewport({ bounds: { south: 37.31, west: 124.41, north: 37.39, east: 124.62 }, zoom: 12 });
    await settle();

    expect(fetchTrailNetwork).toHaveBeenCalledTimes(1);
  });

  it('산을 고르면 디바운스 전이라도 지금 화면 기준으로 칸을 남긴다 (줌이 낮아도 실제 화면 기준)', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();
    service.updateViewport(VIEW_B);
    await settle();
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();

    // 다시 A로 옮기고(줌 아웃) 디바운스가 끝나기 전에 산을 고른다
    service.updateViewport({ ...VIEW_A, zoom: 9 });
    service.beginMountainSeed({ south: 36.0, west: 128.0, north: 36.08, east: 128.1 });

    expect(service.listLoadedCellKeys().sort()).toEqual(['1270_376', '1271_376']);
    expect(trailIds()).toEqual(['way/a']);
  });

  it('산을 고를 때 화면 밖이라도 작성 중인 경로가 지나는 칸은 남긴다', async () => {
    const { service, requests, settle, setRoutePoints } = track(setup());

    service.updateViewport(VIEW_B);
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();
    service.updateViewport(VIEW_A);
    await settle();
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();
    service.updateViewport(VIEW_C);
    setRoutePoints([{ lng: 129.05, lat: 35.15 }]);
    service.beginMountainSeed({ south: 36.0, west: 128.0, north: 36.08, east: 128.1 });

    expect(service.listLoadedCellKeys()).toEqual(['1290_351']);
    expect(trailIds()).toEqual(['way/b']);
  });

  it('산을 고를 때 화면 밖이라도 보호 좌표(경로 작성 산 자동 선택의 기준 등산로 — F26)가 지나는 칸은 남긴다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_B);
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();
    service.updateViewport(VIEW_A);
    await settle();
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();
    service.updateViewport(VIEW_C);
    service.beginMountainSeed({ south: 36.0, west: 128.0, north: 36.08, east: 128.1 }, [{ lng: 129.05, lat: 35.15 }]);

    expect(service.listLoadedCellKeys()).toEqual(['1290_351']);
    expect(trailIds()).toEqual(['way/b']);
  });

  it('퇴출할 때 선택한 산 영역 칸은 남긴다', async () => {
    const { service, requests, settle } = track(setup({ maxCells: 2 }));

    // 산 영역 = 부산 칸 1290_351
    service.beginMountainSeed({ south: 35.11, west: 129.01, north: 35.19, east: 129.09 });

    for (const [index, view] of [VIEW_B, VIEW_C, VIEW_A].entries()) {
      service.updateViewport(view);
      await settle();
      requests[index]!.resolve(createNetwork(requests[index]!.bounds, []));
      await flushPromises();
    }

    expect(service.listLoadedCellKeys().sort()).toEqual(['1270_376', '1271_376', '1290_351']);
  });

  it('산 영역 조회가 실패해도 화면 영역 등산로는 남고 이후 응답도 합친다', async () => {
    const { service, requests, settle } = track(setup());

    service.updateViewport(VIEW_A);
    await settle();
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/a', 127.05, 37.65)]));
    await flushPromises();
    service.beginMountainSeed({ south: 36.0, west: 128.0, north: 36.08, east: 128.1 });
    // MountainService는 실패하면 networkState만 ERROR로 바꾼다
    useExploreStore.getState().setNetworkState(LoadState.ERROR);

    expect(trailIds()).toEqual(['way/a']);

    service.updateViewport(VIEW_B);
    await settle();
    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/b', 129.05, 35.15)]));
    await flushPromises();

    expect(trailIds()).toEqual(['way/a', 'way/b']);
    expect(useExploreStore.getState().graph?.nodes.size).toBeGreaterThan(0);
    expect(useExploreStore.getState().networkState).toBe(LoadState.ERROR);
  });

  it('화면 영역 요청 중에 산을 다시 바꾸면 그 응답은 버리고 새 산 영역과만 합친다', async () => {
    const { service, requests, settle } = track(setup());
    const seedX = { south: 36.0, west: 128.0, north: 36.08, east: 128.1 };
    const seedY = { south: 35.11, west: 129.0, north: 35.19, east: 129.1 };

    service.beginMountainSeed(seedX);
    service.updateViewport(VIEW_A);
    await settle();
    service.beginMountainSeed(seedY);
    requests[0]!.resolve(createNetwork(requests[0]!.bounds, [createTrail('way/stale', 127.05, 37.65)]));
    await flushPromises();

    expect(trailIds()).toEqual([]);
    expect(service.listLoadedCellKeys()).toEqual([]);

    await settle();

    expect(requests).toHaveLength(2);

    requests[1]!.resolve(createNetwork(requests[1]!.bounds, [createTrail('way/view', 127.05, 37.65)]));
    service.applyMountainSeed(createNetwork(seedY, [createTrail('way/seed', 129.05, 35.15)]));
    await flushPromises();

    expect(trailIds()).toEqual(['way/seed', 'way/view']);
    expect(useExploreStore.getState().networkState).toBe(LoadState.READY);
  });
});
