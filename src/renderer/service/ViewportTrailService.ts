import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Poi } from '@shared/model/Poi';
import type { Trail } from '@shared/model/Trail';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildTrailGraph } from '@shared/domain/route/TrailGraph';
import { listTrailTileCellKeys } from '@shared/domain/trailtile/TrailTileFormat';
import { onUserDataReset } from '@renderer/cloud/UserDataReset';
import { LoadState } from '@renderer/model/LoadState';
import { ToastLevel } from '@renderer/model/ToastLevel';
import type { ViewportCellWindow } from '@renderer/map/ViewportTrailCells';
import {
  VIEWPORT_TRAIL_MAX_CELLS,
  computeCoveredBounds,
  computeScreenCellWindow,
  computeViewportCellWindow,
  filterContentByCells,
  findMissingCellWindow,
  isCellKeyInWindow,
  isRequestInsideTrailTileCoverage,
  listPointCellKeys,
  listViewportCellKeys,
  mergeTrailContents,
  selectCellsToEvict,
  toViewportRequestBounds,
} from '@renderer/map/ViewportTrailCells';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { showToast } from '@renderer/state/ToastStore';

/** 지도 이동이 멈춘 뒤 이만큼 기다렸다가 조회한다 (ms) */
export const VIEWPORT_TRAIL_DEBOUNCE_MS = 600;

/**
 * 응답을 모아 한 번에 합치는 최대 대기 (ms). 받는 중인 요청이 모두 끝나면 바로 합치고,
 * 남은 요청이 있으면 첫 응답 뒤 이만큼 모은 것을 한 번에 합친다 (합친 네트워크·그래프 재구성을 응답마다 하지 않게)
 */
export const VIEWPORT_TRAIL_FLUSH_MS = 250;

/** 화면 영역 조회 실패 안내 (연속 실패 중에는 한 번만) */
export const VIEWPORT_TRAIL_FAILURE_MESSAGE = '등산로 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';

/** 지도 화면 (경계·줌) */
export interface ViewportTrailViewport {
  bounds: BoundingBox;
  zoom: number;
}

export interface ViewportTrailServiceDependencies {
  fetchTrailNetwork?: (bounds: BoundingBox) => Promise<TrailNetwork>;
  isFlythroughActive?: () => boolean;
  /** 가상 등산이 끝날 때(isActive true→false) 부를 처리를 등록한다. 해제 함수를 돌려준다 */
  onFlythroughEnd?: (handler: () => void) => () => void;
  /** 국내 등산로 타일 주소가 설정됐는지 — 없으면 모두 공용 Overpass로 가므로 화면 영역 조회를 하지 않는다 */
  hasTrailTiles?: () => boolean;
  /** 작성 중인 경로의 경유점·구간 좌표 (그 칸은 버리지 않는다) */
  getRoutePoints?: () => GeoPoint[];
  maxCells?: number;
}

export interface ViewportTrailService {
  /** 지도 이동이 멈췄을 때(moveend) 부른다 — 0.6초 디바운스 뒤 조회 */
  updateViewport: (viewport: ViewportTrailViewport) => void;
  /** 지도가 내려갈 때: 예약한 조회를 취소한다 (진행 중인 응답은 받은 데이터가 유효하므로 합친다) */
  cancelViewport: () => void;
  /**
   * 산 선택: 네트워크를 그 산 영역으로 새로 시작한다. 지금 화면·작성 중인 경로·protectPoints가 지나는 칸만 남기고, 늦게 올 이전 응답은 버린다.
   * protectPoints: 경로 작성 산 자동 선택 때 고른 등산로·POI 좌표 (화면 밖으로 옮겨 갔어도 남긴다 — F26)
   */
  beginMountainSeed: (bounds: BoundingBox, protectPoints?: GeoPoint[]) => void;
  /** 산 영역 네트워크가 도착했을 때 (호출 쪽이 선택 번호로 늦은 응답을 걸러 낸다) */
  applyMountainSeed: (network: TrailNetwork) => void;
  /** 지금 받아 둔 화면 영역 칸 키 (테스트·디버그용) */
  listLoadedCellKeys: () => string[];
  /** 등록한 처리(사용자 데이터 초기화·가상 등산 종료)와 예약을 해제한다 */
  dispose: () => void;
}

const readRoutePoints = (): GeoPoint[] => {
  const { waypoints, legs } = useRouteStore.getState();

  return [...waypoints.map((waypoint) => waypoint.point), ...legs.flat()];
};

const fetchFromApi = async (bounds: BoundingBox): Promise<TrailNetwork> => window.hike.fetchTrailNetwork(bounds);

const subscribeFlythroughEnd = (handler: () => void): (() => void) =>
  useFlythroughStore.subscribe((state, previous) => {
    if (previous.isActive && !state.isActive) {
      handler();
    }
  });

const readHasTrailTiles = (): boolean => window.hike.hasTrailTiles();

const getExplore = () => useExploreStore.getState();

/** ISO 시각 중 늦은 쪽 (하나가 null이면 다른 쪽) */
const pickLater = (a: string | null, b: string | null): string | null => {
  if (a === null || b === null) {
    return a ?? b;
  }

  return Date.parse(b) > Date.parse(a) ? b : a;
};

/**
 * 화면 영역 등산로 (F24).
 * - 지도 이동이 멈춘 뒤 0.6초 디바운스로, 줌 11 이상·화면 중심이 국내 타일 범위 안이면 화면을 덮는 0.1° 칸(한 변 최대 5칸)을 조회한다.
 *   이미 받았거나 받는 중인 칸만으로 덮이면, 받지 않은 칸 요청 상자의 중심이 국내 범위 밖이면, 등산로 타일 주소가 없으면 요청하지 않는다.
 *   가상 등산 중에는 조회하지 않고, 끝나면 마지막 화면으로 다시 예약한다.
 * - 탐색 네트워크 = 산 선택으로 받은 영역(seed) + 화면 영역 칸들의 누적 합집합 (id 중복 제거, 먼저 들어온 것 유지). 그래프는 합친 등산로로 다시 만든다.
 *   응답은 모아서 합친다: 받는 중인 요청이 모두 끝나면 바로, 아니면 첫 응답 뒤 최대 0.25초 모은 것을 한 번에.
 * - 산을 새로 고르면 지금 화면(디바운스 전 실제 화면 경계 기준)·작성 중인 경로가 지나는 칸만 남기고 다시 시작한다.
 *   그 뒤에 도착한 이전 요청 결과·사용자 데이터 초기화 전 요청 결과는 버린다. 화면만 움직인 경우엔 늦게 온 결과도 합친다.
 * - 칸이 60개를 넘으면 현재 화면·선택한 산 영역·작성 중인 경로가 지나는 칸이 아닌 칸을 오래된 순(마지막으로 화면에 들어온 시각)으로 버린다.
 * - 상태는 viewportTrailState로 따로 두고(networkState는 그대로), 실패 토스트는 연속 실패 중 한 번만 띄운다.
 */
export const createViewportTrailService = ({
  fetchTrailNetwork = fetchFromApi,
  isFlythroughActive = () => useFlythroughStore.getState().isActive,
  onFlythroughEnd = subscribeFlythroughEnd,
  hasTrailTiles = readHasTrailTiles,
  getRoutePoints = readRoutePoints,
  maxCells = VIEWPORT_TRAIL_MAX_CELLS,
}: ViewportTrailServiceDependencies = {}): ViewportTrailService => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let lastViewport: ViewportTrailViewport | null = null;
  /** 지금 화면이 걸치는 칸 범위 (updateViewport마다 바로 갱신 — 줌·국내 범위와 무관). 이 칸은 버리지 않는다 */
  let currentScreen: ViewportCellWindow | null = null;
  /** 산 선택·사용자 데이터 초기화마다 올린다 — 이전 세대의 응답은 버린다 */
  let generation = 0;
  /** 화면 판단 순번 (칸이 마지막으로 화면에 들어온 시각) */
  let viewSeq = 0;
  let inFlightCount = 0;
  let hasNotifiedFailure = false;
  let seed: TrailNetwork | null = null;
  let seedBounds: BoundingBox | null = null;
  /** 받은 화면 영역 응답 중 가장 늦은 조회 시각 */
  let latestViewportFetchedAt: string | null = null;
  /** 마지막 반영 뒤 새 등산로·POI가 들어왔는지 */
  let isDirty = false;
  /** 받은 칸 → 마지막으로 화면에 들어온 순번 */
  const lastSeenByCell = new Map<string, number>();
  const pendingCells = new Set<string>();
  const poolTrails = new Map<string, Trail>();
  const poolPois = new Map<string, Poi>();

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const clearFlushTimer = (): void => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  /** 합친 네트워크를 탐색 상태에 반영한다. 산도 칸도 없으면 null */
  const publish = (networkState: LoadState): void => {
    clearFlushTimer();
    isDirty = false;

    const pool = { trails: [...poolTrails.values()], pois: [...poolPois.values()] };
    const hasPool = pool.trails.length > 0 || pool.pois.length > 0;

    if (!seed && !hasPool) {
      getExplore().setNetwork(null, null, networkState);

      return;
    }

    const merged = mergeTrailContents(seed ? [seed, pool] : [pool]);
    const bounds = computeCoveredBounds(lastSeenByCell.keys(), seed?.bounds ?? seedBounds);
    const network: TrailNetwork = {
      bounds: bounds ?? { south: 0, west: 0, north: 0, east: 0 },
      trails: merged.trails,
      pois: merged.pois,
      fetchedAt: pickLater(seed?.fetchedAt ?? null, latestViewportFetchedAt) ?? new Date().toISOString(),
    };

    getExplore().setNetwork(network, buildTrailGraph(network.trails), networkState);
  };

  /** 남은 칸에 걸치지 않는 화면 영역 등산로·POI를 버린다 */
  const prunePool = (): void => {
    const cells = new Set(lastSeenByCell.keys());
    const kept = filterContentByCells({ trails: [...poolTrails.values()], pois: [...poolPois.values()] }, cells);
    const keptTrailIds = new Set(kept.trails.map((trail) => trail.id));
    const keptPoiIds = new Set(kept.pois.map((poi) => poi.id));

    for (const id of [...poolTrails.keys()]) {
      if (!keptTrailIds.has(id)) {
        poolTrails.delete(id);
      }
    }

    for (const id of [...poolPois.keys()]) {
      if (!keptPoiIds.has(id)) {
        poolPois.delete(id);
      }
    }
  };

  const isOnScreen = (key: string): boolean => currentScreen !== null && isCellKeyInWindow(key, currentScreen);

  const collectProtectedCells = (): Set<string> => {
    const keys = new Set([...lastSeenByCell.keys()].filter(isOnScreen));

    if (seedBounds) {
      for (const key of listTrailTileCellKeys(seedBounds)) {
        keys.add(key);
      }
    }

    for (const key of listPointCellKeys(getRoutePoints())) {
      keys.add(key);
    }

    return keys;
  };

  /** 한도를 넘었으면 버린다. 버린 칸이 있으면 true */
  const evictOverflow = (): boolean => {
    if (lastSeenByCell.size <= maxCells) {
      return false;
    }

    const evicted = selectCellsToEvict(lastSeenByCell, collectProtectedCells(), maxCells);

    for (const key of evicted) {
      lastSeenByCell.delete(key);
    }

    if (evicted.length > 0) {
      prunePool();
    }

    return evicted.length > 0;
  };

  /** 모아 둔 응답을 반영한다. 한도를 넘었으면 버리고, 새로 들어온 등산로·POI나 버린 칸이 있을 때만 네트워크를 다시 만든다 */
  const flush = (): void => {
    clearFlushTimer();

    const hasEvicted = evictOverflow();

    if (isDirty || hasEvicted) {
      publish(getExplore().networkState);
    }
  };

  /** 받는 중인 요청이 모두 끝났으면 바로, 아니면 첫 응답 뒤 VIEWPORT_TRAIL_FLUSH_MS에 한 번 반영한다 */
  const requestFlush = (): void => {
    if (inFlightCount === 0) {
      flush();

      return;
    }

    flushTimer ??= setTimeout(flush, VIEWPORT_TRAIL_FLUSH_MS);
  };

  const settleInFlight = (state: LoadState): void => {
    inFlightCount = Math.max(0, inFlightCount - 1);
    getExplore().setViewportTrailState(inFlightCount > 0 ? LoadState.LOADING : state);
  };

  /** 받은 결과를 풀에 담는다 (반영은 flush가 모아서 한다) */
  const mergeResult = (keys: string[], network: TrailNetwork, seenSeq: number): void => {
    for (const key of keys) {
      lastSeenByCell.set(key, Math.max(lastSeenByCell.get(key) ?? 0, seenSeq));
    }

    for (const trail of network.trails) {
      if (!poolTrails.has(trail.id)) {
        poolTrails.set(trail.id, trail);
        isDirty = true;
      }
    }

    for (const poi of network.pois) {
      if (!poolPois.has(poi.id)) {
        poolPois.set(poi.id, poi);
        isDirty = true;
      }
    }

    latestViewportFetchedAt = pickLater(latestViewportFetchedAt, network.fetchedAt);
  };

  const loadViewport = async (viewport: ViewportTrailViewport): Promise<void> => {
    if (isFlythroughActive() || !hasTrailTiles()) {
      return;
    }

    const cellWindow = computeViewportCellWindow(viewport.bounds, viewport.zoom);

    // 줌이 낮거나 국외면 새로 받지 않는다 (이미 받은 등산로는 그대로 둔다)
    if (!cellWindow) {
      return;
    }

    viewSeq += 1;

    const seenSeq = viewSeq;

    for (const key of listViewportCellKeys(cellWindow)) {
      if (lastSeenByCell.has(key)) {
        lastSeenByCell.set(key, seenSeq);
      }
    }

    const missing = findMissingCellWindow(cellWindow, (key) => lastSeenByCell.has(key) || pendingCells.has(key));

    // 요청 상자 중심이 국내 범위 밖이면 TrailTileService가 공용 Overpass로 보내므로 받지 않는다
    if (!missing || !isRequestInsideTrailTileCoverage(missing)) {
      return;
    }

    const requestKeys = listViewportCellKeys(missing);
    const ownKeys = requestKeys.filter((key) => !lastSeenByCell.has(key) && !pendingCells.has(key));
    const requestGeneration = generation;

    for (const key of ownKeys) {
      pendingCells.add(key);
    }

    inFlightCount += 1;
    getExplore().setViewportTrailState(LoadState.LOADING);

    try {
      const network = await fetchTrailNetwork(toViewportRequestBounds(missing));

      if (requestGeneration !== generation) {
        return;
      }

      for (const key of ownKeys) {
        pendingCells.delete(key);
      }

      hasNotifiedFailure = false;
      mergeResult(requestKeys, network, seenSeq);
      settleInFlight(LoadState.READY);
      requestFlush();
    } catch {
      if (requestGeneration !== generation) {
        return;
      }

      for (const key of ownKeys) {
        pendingCells.delete(key);
      }

      settleInFlight(LoadState.ERROR);

      // 다른 요청의 응답을 모아 두는 중이었다면 남은 요청이 없을 때 반영한다
      if (inFlightCount === 0) {
        flush();
      }

      // 실패가 이어지면 처음 한 번만 알린다 (지도를 움직일 때마다 토스트가 쌓이지 않게)
      if (!hasNotifiedFailure) {
        hasNotifiedFailure = true;
        showToast(VIEWPORT_TRAIL_FAILURE_MESSAGE, ToastLevel.WARNING);
      }
    }
  };

  const schedule = (viewport: ViewportTrailViewport): void => {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void loadViewport(viewport);
    }, VIEWPORT_TRAIL_DEBOUNCE_MS);
  };

  /** 이전 세대의 진행 중인 요청을 버린다 */
  const startGeneration = (): void => {
    generation += 1;
    pendingCells.clear();
    inFlightCount = 0;

    if (getExplore().viewportTrailState === LoadState.LOADING) {
      getExplore().setViewportTrailState(LoadState.IDLE);
    }
  };

  const updateViewport: ViewportTrailService['updateViewport'] = (viewport) => {
    lastViewport = viewport;
    // 디바운스·줌·국내 범위와 무관하게 지금 화면 그대로 (산 선택 때 남길 칸·퇴출 보호 칸)
    currentScreen = computeScreenCellWindow(viewport.bounds);

    if (isFlythroughActive()) {
      clearTimer();

      return;
    }

    schedule(viewport);
  };

  const cancelViewport: ViewportTrailService['cancelViewport'] = () => {
    clearTimer();
    lastViewport = null;
  };

  const beginMountainSeed: ViewportTrailService['beginMountainSeed'] = (bounds, protectPoints = []) => {
    startGeneration();
    seed = null;
    seedBounds = bounds;

    // 지금 화면 안 칸과 작성 중인 경로·보호 좌표(F26)가 지나는 칸만 남긴다
    const keptKeys = listPointCellKeys([...getRoutePoints(), ...protectPoints]);

    for (const key of [...lastSeenByCell.keys()]) {
      if (!isOnScreen(key) && !keptKeys.has(key)) {
        lastSeenByCell.delete(key);
      }
    }

    prunePool();
    publish(LoadState.LOADING);

    // 버린 요청이 덮던 칸을 다시 받는다 (이미 받은 칸만이면 요청하지 않는다)
    if (lastViewport) {
      schedule(lastViewport);
    }
  };

  const applyMountainSeed: ViewportTrailService['applyMountainSeed'] = (network) => {
    seed = network;
    seedBounds = network.bounds;
    publish(LoadState.READY);
  };

  const resetAll = (): void => {
    startGeneration();
    seed = null;
    seedBounds = null;
    latestViewportFetchedAt = null;
    isDirty = false;
    clearFlushTimer();
    lastSeenByCell.clear();
    poolTrails.clear();
    poolPois.clear();
    hasNotifiedFailure = false;

    // 탐색 상태는 초기화가 이미 비웠다. 같은 화면을 다시 받는다
    if (lastViewport) {
      schedule(lastViewport);
    }
  };

  const unsubscribeReset = onUserDataReset(resetAll);
  // 가상 등산 중에는 조회하지 않았으니, 끝나면 마지막 화면으로 다시 예약한다
  const unsubscribeFlythroughEnd = onFlythroughEnd(() => {
    if (lastViewport) {
      schedule(lastViewport);
    }
  });

  const listLoadedCellKeys: ViewportTrailService['listLoadedCellKeys'] = () => [...lastSeenByCell.keys()];

  const dispose: ViewportTrailService['dispose'] = () => {
    clearTimer();
    clearFlushTimer();
    generation += 1;
    unsubscribeReset();
    unsubscribeFlythroughEnd();
  };

  return {
    updateViewport,
    cancelViewport,
    beginMountainSeed,
    applyMountainSeed,
    listLoadedCellKeys,
    dispose,
  };
};

/** 데스크탑·웹 지도가 함께 쓰는 화면 영역 등산로 서비스 */
export const viewportTrailService: ViewportTrailService = createViewportTrailService();
