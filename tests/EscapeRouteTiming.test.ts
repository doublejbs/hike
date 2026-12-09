import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HikingPace } from '@shared/model/HikingPace';
import type { EscapeRoute } from '@shared/model/EscapeRoute';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import { PackWeight } from '@shared/model/PackWeight';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { computeDistance as computeSegment } from '@shared/domain/geo/GeoMath';
import { listTrailEndNodeIds } from '@shared/domain/route/EscapeRoute';
import { estimateDuration } from '@shared/domain/route/HikingTime';
import { computeEscapeTiming, resolveEscapeSeconds } from '@shared/domain/route/EscapeRouteTiming';
import { EscapeSectionMode } from '@renderer/model/EscapeSectionMode';
import { LoadState } from '@renderer/model/LoadState';
import { elevationSampler } from '@renderer/service/ElevationSampler';
import { escapeRouteCache } from '@renderer/service/EscapeRouteCache';
import {
  ESCAPE_ANALYSIS_DEBOUNCE_MS,
  analyzeEscapeRoutes,
  resetEscapeRoutes,
  scheduleEscapeAnalysis,
} from '@renderer/service/EscapeRouteService';
import type { EscapeTimingEntry } from '@renderer/state/EscapeRouteStore';
import { selectCurrentEscapeRoute, useEscapeRouteStore } from '@renderer/state/EscapeRouteStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import {
  ESCAPE_ALL_AT_EXIT_MESSAGE,
  ESCAPE_NO_CHECKPOINT_MESSAGE,
  ESCAPE_NO_ELEVATION_TEXT,
  ESCAPE_NO_ELEVATION_TITLE,
  ESCAPE_TIME_LOADING_TEXT,
  buildEscapeRowDisplays,
  describeFarthestSummary,
  resolveEscapeSectionMode,
} from '@renderer/util/EscapeRouteDisplay';
import { formatCheckpointLabel } from '@renderer/util/Format';
import { TRAILS, createGraph, createRoute, nodePoint, parkingPoi } from './EscapeRouteFixtures';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/map/CameraMoves', () => ({ fitToPath: vi.fn() }));
vi.mock('@renderer/map/MapRegistry', () => ({ getMap: vi.fn(() => null) }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: {
    sampleElevations: vi.fn(),
    sampleElevationValues: vi.fn(),
  },
}));

const point = (lat: number): GeoPoint => ({ lng: 127, lat });

/** 1 km를 내려가는 프로파일: 400 m → 300 m */
const DESCENT_PROFILE: ProfileSample[] = [0, 250, 500, 750, 1000].map((distance, index) => ({
  distance,
  elevation: 400 - index * 25,
  point: point(37.5 + distance / 111_195),
}));

const SETTINGS: TimetableSettings = {
  pace: HikingPace.SLOW,
  pack: PackWeight.HEAVY,
  restMinutesPerHour: 10,
  stayMinutes: [0, 120, 0],
};

describe('탈출로 시간·하강 (F28-C)', () => {
  it('고도 프로파일에서 누적 하강과 Tobler 이동 시간을 구한다', () => {
    const timing = computeEscapeTiming(DESCENT_PROFILE);

    expect(timing.descent).toBe(100);
    expect(timing.toblerSeconds).toBeCloseTo(estimateDuration(DESCENT_PROFILE), 9);
    expect(computeEscapeTiming([])).toEqual({ descent: 0, toblerSeconds: 0 });
  });

  it('시간표를 쓸 수 없으면 Tobler 시간 그대로', () => {
    expect(resolveEscapeSeconds(3600, null)).toBe(3600);
  });

  it('시간표를 쓸 수 있으면 페이스·짐 배율과 휴식 비율을 적용한다 (머묾은 없음)', () => {
    // 3600 × 1.3 × 1.25 = 5850초 이동 + 5850 / 3600 × 10분 = 975초 휴식
    expect(resolveEscapeSeconds(3600, SETTINGS)).toBeCloseTo(6825, 9);
    expect(
      resolveEscapeSeconds(3600, { pace: HikingPace.FAST, pack: PackWeight.LIGHT, restMinutesPerHour: 0, stayMinutes: [] }),
    ).toBeCloseTo(2880, 9);
  });

  it('모르는 값이 들어온 설정은 기본값으로 정규화해 쓴다', () => {
    const broken = { pace: 'RUN', pack: PackWeight.LIGHT, restMinutesPerHour: 99, stayMinutes: [] } as unknown as TimetableSettings;

    // 기본: NORMAL·LIGHT·휴식 10분 → 3600 + 600
    expect(resolveEscapeSeconds(3600, broken)).toBeCloseTo(4200, 9);
  });

  it('유효하지 않은 시간은 0으로 본다', () => {
    expect(resolveEscapeSeconds(Number.NaN, SETTINGS)).toBe(0);
    expect(resolveEscapeSeconds(-5, null)).toBe(0);
  });
});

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

/** 경로 분석이 끝난 상태로 경로를 둔다 (DEM 요청 없이). 경로 프로파일의 출발·도착 고도는 300 m */
const placeRoute = (nodeIds: string[], hasElevationFailed = false): void => {
  const { waypoints, legs } = createRoute(graph, nodeIds);
  const store = useRouteStore.getState();
  const last = legs.at(-1)!.at(-1)!;

  store.setGeometry({ waypoints, legs, sourcePath: null });
  store.setAnalysis(
    {
      profile: [
        { distance: 0, elevation: hasElevationFailed ? 0 : 300, point: waypoints[0]!.point },
        { distance: STATS.distance, elevation: hasElevationFailed ? 0 : 300, point: last },
      ],
      times: [],
      waypointDistances: [],
      stats: hasElevationFailed ? { ...STATS, minElevation: 0, maxElevation: 0 } : STATS,
      legStats: legs.map(() => STATS),
      maxSacScale: undefined,
      path: [],
      hasElevationFailed,
    },
    LoadState.READY,
  );
};

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

const createDeferred = <T>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
};

type ValuesResult = { values: Array<number | null>; missingCount: number; loadedTileCount: number };

const toValuesResult = (values: Array<number | null>): ValuesResult => ({
  values,
  missingCount: values.filter((value) => value === null).length,
  loadedTileCount: 1,
});

/** 점마다 같은 고도 */
const flat = (points: unknown[], elevation: number): ValuesResult => toValuesResult(points.map(() => elevation));

/** 점마다 번갈아 크게 오르내리는 고도 (하강이 크게 잡힌다) */
const jagged = (points: unknown[]): ValuesResult =>
  toValuesResult(points.map((_, index) => (index % 2 === 0 ? 300 : 900)));

const toPointKey = (target: GeoPoint): string => `${target.lng},${target.lat}`;

const TRAIL_END_POINT_KEYS = new Set(listTrailEndNodeIds(graph).map((nodeId) => toPointKey(nodePoint(graph, nodeId))));

/** 등산로 끝 노드 고도 요청인지 (탈출로 요청은 20 m 리샘플 점이 섞여 있다) */
const isNodeRequest = (points: GeoPoint[]): boolean =>
  points.length > 0 && points.every((target) => TRAIL_END_POINT_KEYS.has(toPointKey(target)));

type TimingSampler = (points: GeoPoint[], signal?: AbortSignal) => Promise<ValuesResult>;

/** 탈출로(행) 고도 요청만 따로 기록·응답한다. 등산로 끝 노드 고도는 모두 300 m */
let sampleTimings: TimingSampler = async (points) => flat(points, 300);
let timingCalls: Array<{ points: GeoPoint[]; signal: AbortSignal | undefined }> = [];

const readTimingStates = (): LoadState[] => useEscapeRouteStore.getState().timings.map((entry) => entry.state);

describe('탈출로 시간 계산 흐름 (F28-C)', () => {
  beforeEach(() => {
    sampleTimings = async (points) => flat(points, 300);
    timingCalls = [];
    vi.mocked(elevationSampler.sampleElevationValues)
      .mockReset()
      .mockImplementation(async (points, signal) => {
        if (isNodeRequest(points)) {
          return flat(points, 300);
        }

        timingCalls.push({ points, signal });

        return sampleTimings(points, signal);
      });
    escapeRouteCache.nodeElevations.clear();
    escapeRouteCache.timings.clear();
    resetEscapeRoutes();
    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);
    useRouteStore.getState().resetRoute();
    useEscapeRouteStore.getState().reset();
    useExploreStore.getState().setMountain(MOUNTAIN);
    useExploreStore.getState().setNetwork(NETWORK, graph, LoadState.READY);
  });

  afterEach(() => {
    resetEscapeRoutes();
    vi.useRealTimers();
  });

  it('고도를 받는 동안은 행마다 "계산 중", 받으면 하강·시간이 채워진다', async () => {
    const deferred = createDeferred<ValuesResult>();

    sampleTimings = async () => deferred.promise;
    placeRoute(['m0', 'm10', 'm20']);

    const running = analyzeEscapeRoutes();

    await vi.waitFor(() => expect(timingCalls).toHaveLength(1));

    expect(useEscapeRouteStore.getState().status).toBe(LoadState.READY);
    expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.LOADING));

    deferred.resolve(flat(timingCalls[0]!.points, 300));
    await running;

    expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.READY));

    for (const entry of useEscapeRouteStore.getState().timings) {
      expect(entry.timing?.descent).toBe(0);
      expect(entry.timing?.toblerSeconds).toBeGreaterThan(0);
    }
  });

  it('고도 요청이 실패하면 모든 행이 ERROR', async () => {
    sampleTimings = async () => {
      throw new Error('타일 실패');
    };
    placeRoute(['m0', 'm10', 'm20']);

    await analyzeEscapeRoutes();

    expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.ERROR));
    expect(useEscapeRouteStore.getState().routes).toHaveLength(5);
  });

  it('빠진 고도는 행마다 따로 채운다 — 행 전체가 빠진 행만 ERROR, 이웃 행 값으로 채우지 않는다', async () => {
    placeRoute(['m0', 'm10', 'm20']);
    // 첫 행 전체가 빠지고, 둘째 행은 첫 점만 빠진다. 나머지 행은 900 m (빠진 첫 행을 이웃 값으로 채우면 하강이 생긴다)
    sampleTimings = async (points) => {
      const routes = useEscapeRouteStore.getState().routes;
      const lengths = routes.map((escape) => {
        let count = 1;

        for (let index = 1; index < escape.path.length; index += 1) {
          count += Math.max(1, Math.ceil(computeSegment(escape.path[index - 1]!, escape.path[index]!) / 20));
        }

        return count;
      });
      const values: Array<number | null> = [];

      lengths.forEach((length, row) => {
        for (let index = 0; index < length; index += 1) {
          if (row === 0 || (row === 1 && index === 0)) {
            values.push(null);
          } else {
            values.push(row === 1 ? 500 : 900);
          }
        }
      });

      expect(values).toHaveLength(points.length);

      return toValuesResult(values);
    };

    await analyzeEscapeRoutes();

    const timings = useEscapeRouteStore.getState().timings;

    expect(timings.map((entry) => entry.state)).toEqual([
      LoadState.ERROR,
      LoadState.READY,
      LoadState.READY,
      LoadState.READY,
      LoadState.READY,
    ]);
    // 둘째 행의 빠진 첫 점은 같은 행의 다음 값(500 m)으로 채워 하강이 없다 — 앞 행(900 m)을 쓰지 않는다
    expect(timings[1]?.timing?.descent).toBe(0);
  });

  it('빠진 고도가 있던 행은 캐시하지 않는다 — 다시 계산하면 그 행만 고도를 다시 받는다', async () => {
    placeRoute(['m0', 'm10', 'm20']);
    sampleTimings = async (points) => toValuesResult(points.map((_, index) => (index === 0 ? null : 300)));
    await analyzeEscapeRoutes();

    // 경로를 다시 만들면(같은 모양) 캐시된 행은 바로 READY, 결측이 있던 첫 행만 다시 요청한다
    sampleTimings = async (points) => flat(points, 300);
    placeRoute(['m0', 'm10', 'm20']);
    await analyzeEscapeRoutes();

    expect(timingCalls).toHaveLength(2);
    expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.READY));
    expect(timingCalls[1]!.points.length).toBeLessThan(timingCalls[0]!.points.length);
  });

  it('경로가 바뀌면 진행 중이던 이전 계산 결과는 버린다', async () => {
    const first = createDeferred<ValuesResult>();
    let callCount = 0;

    sampleTimings = async (points) => {
      callCount += 1;

      return callCount === 1 ? first.promise : flat(points, 300);
    };
    placeRoute(['m0', 'm10', 'm20']);

    const stale = analyzeEscapeRoutes();

    await vi.waitFor(() => expect(timingCalls).toHaveLength(1));

    placeRoute(['m0', 'm10', 's3']);
    await analyzeEscapeRoutes();

    const latestWaypoints = useRouteStore.getState().waypoints;

    expect(timingCalls[0]!.signal?.aborted).toBe(true);
    first.resolve(jagged(timingCalls[0]!.points));
    await stale;

    const state = useEscapeRouteStore.getState();

    expect(state.waypoints).toBe(latestWaypoints);
    expect(state.timings.every((entry) => entry.state === LoadState.READY && entry.timing?.descent === 0)).toBe(true);
  });

  it.each([
    ['늦게 받음', (deferred: Deferred<ValuesResult>, points: GeoPoint[]) => deferred.resolve(jagged(points))],
    ['취소로 실패', (deferred: Deferred<ValuesResult>) => deferred.reject(new Error('aborted'))],
  ])(
    '경로가 바뀐 뒤 새 결과가 나오기 전(하산 지점 찾는 중)에 이전 경로의 고도 요청이 끝나도(%s) 표에 쓰지 않는다',
    async (_label, settle) => {
      const stale = createDeferred<ValuesResult>();
      const nodes = createDeferred<void>();

      sampleTimings = async () => stale.promise;
      placeRoute(['m0', 'm10', 'm20']);

      const running = analyzeEscapeRoutes();

      await vi.waitFor(() => expect(timingCalls).toHaveLength(1));

      // 새 경로의 등산로 끝 고도 요청을 붙잡아 새 경로를 LOADING에 둔다
      escapeRouteCache.nodeElevations.clear();
      vi.mocked(elevationSampler.sampleElevationValues).mockImplementation(async (points, signal) => {
        if (isNodeRequest(points)) {
          await nodes.promise;

          return flat(points, 300);
        }

        timingCalls.push({ points, signal });

        return flat(points, 300);
      });
      placeRoute(['m0', 'm10', 's3']);

      const next = analyzeEscapeRoutes();

      settle(stale, timingCalls[0]!.points);
      await running;

      expect(useEscapeRouteStore.getState()).toMatchObject({ status: LoadState.LOADING, timings: [] });

      nodes.resolve();
      await next;

      const state = useEscapeRouteStore.getState();

      expect(state.status).toBe(LoadState.READY);
      // 지형 값이라 이전 응답이 남긴 캐시는 같은 탈출로에 그대로 쓴다 — 모든 행이 새 경로 기준으로 채워진다
      expect(state.waypoints).toBe(useRouteStore.getState().waypoints);
      expect(state.timings).toHaveLength(state.routes.length);
      expect(state.timings.every((entry) => entry.state === LoadState.READY)).toBe(true);
    },
  );

  it('리셋(언마운트·잠금) 뒤 늦게 끝난 계산은 결과를 남기지 않는다', async () => {
    const deferred = createDeferred<ValuesResult>();

    sampleTimings = async () => deferred.promise;
    placeRoute(['m0', 'm10', 'm20']);

    const running = analyzeEscapeRoutes();

    await vi.waitFor(() => expect(timingCalls).toHaveLength(1));
    resetEscapeRoutes();

    deferred.resolve(flat(timingCalls[0]!.points, 300));
    await running;

    expect(useEscapeRouteStore.getState()).toMatchObject({ status: LoadState.IDLE, routes: [], timings: [] });
  });

  it('진행 중 계산을 리셋하면 고도 요청을 취소 신호로 끊는다', async () => {
    sampleTimings = async () => new Promise<ValuesResult>(() => undefined);
    placeRoute(['m0', 'm10', 'm20']);

    void analyzeEscapeRoutes();
    await vi.waitFor(() => expect(timingCalls).toHaveLength(1));
    resetEscapeRoutes();

    expect(timingCalls[0]!.signal?.aborted).toBe(true);
  });

  it('그래프만 바뀌고 입력(확인 지점·후보)이 같으면 다시 계산하지 않는다 — 결과·고도 요청 그대로', async () => {
    placeRoute(['m0', 'm10', 'm20']);
    await analyzeEscapeRoutes();

    const routesBefore = useEscapeRouteStore.getState().routes;
    const nodeCallsBefore = vi.mocked(elevationSampler.sampleElevationValues).mock.calls.length;

    // 화면 이동(F24)으로 그래프 객체만 새로 만들어진 경우
    useExploreStore.getState().setNetwork(NETWORK, createGraph(), LoadState.READY);
    await analyzeEscapeRoutes();

    expect(useEscapeRouteStore.getState().routes).toBe(routesBefore);
    expect(vi.mocked(elevationSampler.sampleElevationValues).mock.calls.length).toBe(nodeCallsBefore);
    expect(timingCalls).toHaveLength(1);
    expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.READY));
  });

  it('그래프만 바뀐 재계산은 진행 중인 행별 고도 요청을 끊지 않고, 그 결과가 표에 들어간다', async () => {
    const deferred = createDeferred<ValuesResult>();

    sampleTimings = async () => deferred.promise;
    placeRoute(['m0', 'm10', 'm20']);

    const running = analyzeEscapeRoutes();

    await vi.waitFor(() => expect(timingCalls).toHaveLength(1));
    useExploreStore.getState().setNetwork(NETWORK, createGraph(), LoadState.READY);
    await analyzeEscapeRoutes();

    expect(timingCalls[0]!.signal?.aborted).toBe(false);

    deferred.resolve(flat(timingCalls[0]!.points, 300));
    await running;

    expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.READY));
  });

  it('잇단 재계산 요청은 200 ms 디바운스로 한 번만 계산한다', async () => {
    vi.useFakeTimers();
    placeRoute(['m0', 'm10', 'm20']);

    scheduleEscapeAnalysis();
    scheduleEscapeAnalysis();
    scheduleEscapeAnalysis();
    await vi.advanceTimersByTimeAsync(ESCAPE_ANALYSIS_DEBOUNCE_MS - 1);

    expect(useEscapeRouteStore.getState().status).toBe(LoadState.IDLE);

    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await vi.waitFor(() => expect(readTimingStates()).toEqual(Array.from({ length: 5 }, () => LoadState.READY)));

    expect(ESCAPE_ANALYSIS_DEBOUNCE_MS).toBe(200);
    expect(timingCalls).toHaveLength(1);
  });

  it('경로 고도 분석이 실패했으면 고도 기준 후보가 없어 모든 행이 "하산 지점 없음"(NO_EXIT)', async () => {
    placeRoute(['m0', 'm10', 'm20'], true);

    await analyzeEscapeRoutes();

    const { routes, status, checkpointCount } = useEscapeRouteStore.getState();

    expect(routes).toHaveLength(5);
    expect(routes.every((escape) => escape.exit === null)).toBe(true);
    expect(
      resolveEscapeSectionMode({
        hasRoute: true,
        isOnGraph: true,
        isAvailable: true,
        analysisState: LoadState.READY,
        status,
        routes,
        checkpointCount,
      }),
    ).toBe(EscapeSectionMode.NO_EXIT);
    expect(timingCalls).toHaveLength(0);
  });

  it('확인 지점이 있었지만 모두 하산 지점 위(탈출 거리 0)라 빠지면 ALL_AT_EXIT — 짧은 경로(NO_CHECKPOINT)와 구분한다', async () => {
    const pois = [parkingPoi('poi/mid', nodePoint(graph, 'm2'), '중간 주차장')];

    useExploreStore.getState().setNetwork({ ...NETWORK, pois }, graph, LoadState.READY);
    placeRoute(['m0', 'm2', 'm4']);
    await analyzeEscapeRoutes();

    const { routes, status, checkpointCount } = useEscapeRouteStore.getState();

    expect(routes).toEqual([]);
    expect(checkpointCount).toBe(1);
    expect(
      resolveEscapeSectionMode({
        hasRoute: true,
        isOnGraph: true,
        isAvailable: true,
        analysisState: LoadState.READY,
        status,
        routes,
        checkpointCount,
      }),
    ).toBe(EscapeSectionMode.ALL_AT_EXIT);
  });
});

describe('탈출로 표시 문구 (F28-D)', () => {
  it('요약·지점 이름은 공용 거리·시간 형식(formatDistance·formatDuration)을 쓴다', () => {
    expect(describeFarthestSummary(1000, 1080)).toBe('가장 먼 지점에서 하산까지 1.00 km · 18m');
    expect(describeFarthestSummary(2380, 3900)).toBe('가장 먼 지점에서 하산까지 2.38 km · 1h 05m');
    expect(describeFarthestSummary(640, null)).toBe('가장 먼 지점에서 하산까지 640 m');
    expect(formatCheckpointLabel(1445.5)).toBe('1.45 km 지점');
    expect(formatCheckpointLabel(444.8)).toBe('445 m 지점');
  });

  it('표 행: 고도를 받지 못한 행은 "고도 없음"(설명 포함), 받는 중은 "계산 중", 하산 지점 없음과 구분된다', () => {
    const base = {
      checkpoint: { nodeId: 'm10', point: nodePoint(graph, 'm10'), distance: 1112, waypointIndex: 1, legIndex: 1, vertexIndex: 0 },
      exit: { nodeId: 's3', kind: 'TRAIL_END', name: '등산로 끝', point: nodePoint(graph, 's3') },
      path: [nodePoint(graph, 'm10'), nodePoint(graph, 's3')],
      distance: 264,
      isFarthest: true,
    } as never;
    const unreachable = { ...(base as object), exit: null, path: [], distance: null, isFarthest: false } as never;
    const entries: EscapeTimingEntry[] = [
      { state: LoadState.ERROR, timing: null },
      { state: LoadState.LOADING, timing: null },
      { state: LoadState.READY, timing: { descent: 120, toblerSeconds: 1080 } },
      { state: LoadState.IDLE, timing: null },
    ];
    const rows = buildEscapeRowDisplays([base, base, base, unreachable], entries, null, null);

    expect(rows[0]).toMatchObject({ time: ESCAPE_NO_ELEVATION_TEXT, timeTitle: ESCAPE_NO_ELEVATION_TITLE, descent: '—' });
    expect(rows[1]).toMatchObject({ time: ESCAPE_TIME_LOADING_TEXT, descent: '', timeTitle: null });
    expect(rows[2]).toMatchObject({ time: '18m', descent: '120 m', distance: '264 m', pointLabel: '경유', waypointNumber: 2 });
    expect(rows[3]).toMatchObject({ exitName: '하산 지점 없음', time: '—', isReachable: false });
    // 스크린리더 설명에 하강·시간이 들어간다
    expect(rows[2]?.ariaLabel).toBe('2번 경유점 (하산이 가장 먼 지점): 등산로 끝 264 m, 하강 120 m, 시간 18m');
    expect(rows[0]?.ariaLabel).toContain(ESCAPE_NO_ELEVATION_TITLE);
  });

  it('섹션 표시 방식: 경로 없음·그래프 밖은 숨김, 잠김, 분석 중, 결과', () => {
    const base = {
      hasRoute: true,
      isOnGraph: true,
      isAvailable: true,
      analysisState: LoadState.READY,
      status: LoadState.READY,
      routes: [],
      checkpointCount: 0,
    };
    const reachable = { exit: { nodeId: 'a' } } as never;
    const unreachable = { exit: null } as never;

    expect(resolveEscapeSectionMode({ ...base, hasRoute: false })).toBe(EscapeSectionMode.HIDDEN);
    expect(resolveEscapeSectionMode({ ...base, isOnGraph: false, isAvailable: false })).toBe(EscapeSectionMode.HIDDEN);
    expect(resolveEscapeSectionMode({ ...base, isAvailable: false })).toBe(EscapeSectionMode.LOCKED);
    expect(resolveEscapeSectionMode({ ...base, analysisState: LoadState.LOADING })).toBe(EscapeSectionMode.WAITING);
    expect(resolveEscapeSectionMode({ ...base, status: LoadState.LOADING })).toBe(EscapeSectionMode.LOADING);
    expect(resolveEscapeSectionMode(base)).toBe(EscapeSectionMode.NO_CHECKPOINT);
    expect(resolveEscapeSectionMode({ ...base, checkpointCount: 2 })).toBe(EscapeSectionMode.ALL_AT_EXIT);
    expect(resolveEscapeSectionMode({ ...base, checkpointCount: 2, routes: [reachable] })).toBe(EscapeSectionMode.READY);
    expect(ESCAPE_NO_CHECKPOINT_MESSAGE).toBe('경로가 짧아 탈출로를 확인할 지점이 없습니다.');
    expect(ESCAPE_ALL_AT_EXIT_MESSAGE).toBe('확인할 지점이 모두 하산 지점에 있습니다.');
    expect(resolveEscapeSectionMode({ ...base, routes: [unreachable] })).toBe(EscapeSectionMode.NO_EXIT);
    expect(resolveEscapeSectionMode({ ...base, routes: [unreachable, reachable] })).toBe(EscapeSectionMode.READY);
  });
});

describe('지도 탈출로 강조 — 현재 경로의 결과만 (F28-D)', () => {
  const resultRoute = createRoute(graph, ['m0', 'm10', 'm20']);
  const escape: EscapeRoute = {
    checkpoint: { nodeId: 'm10', point: nodePoint(graph, 'm10'), distance: 1112, waypointIndex: 1, legIndex: 1, vertexIndex: 0 },
    exit: null,
    path: [],
    distance: null,
    isFarthest: false,
  };
  const state = {
    waypoints: resultRoute.waypoints,
    routes: [escape],
    selectedKey: '1:0:m10',
  };

  it('결과를 만든 경유점 배열이 지금 경로와 같을 때만 고른 탈출로를 돌려준다 (결과 배열의 원소 그대로)', () => {
    expect(selectCurrentEscapeRoute(state, state.waypoints)).toBe(escape);
    expect(selectCurrentEscapeRoute(state, state.waypoints)).toBe(selectCurrentEscapeRoute(state, state.waypoints));
  });

  it('경로를 고친 직후(디바운스로 아직 다시 계산하기 전)에는 이전 강조를 보이지 않는다', () => {
    const edited = createRoute(graph, ['m0', 'm10', 's3']).waypoints;

    expect(selectCurrentEscapeRoute(state, edited)).toBeNull();
    expect(selectCurrentEscapeRoute({ ...state, selectedKey: null }, state.waypoints)).toBeNull();
  });
});
