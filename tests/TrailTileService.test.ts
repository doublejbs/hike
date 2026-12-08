import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeTrailTile } from '@shared/domain/trailtile/TrailTileFormat';
import type { TrailTileManifest } from '@shared/domain/trailtile/TrailTileManifest';
import { PoiKind } from '@shared/model/PoiKind';
import { TrailKind } from '@shared/model/TrailKind';
import type { CacheGuard, CachePort } from '@shared/port/CachePort';
import type { ClockPort } from '@shared/port/ClockPort';
import type { HttpPort, HttpRequestOptions } from '@shared/port/HttpPort';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { createHikeDataGateway } from '@shared/service/HikeDataGateway';

const START_TIME = Date.parse('2026-12-03T00:00:00Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const BASE_URL = 'https://ridgeline.example/trail-tiles/v1/';
const MANIFEST_URL = `${BASE_URL}manifest.json`;
const OVERPASS_ENDPOINT = 'https://overpass.example/api/interpreter';
const FETCH_ERROR = '등산로 데이터를 불러오지 못했습니다';
/** 칸 1269_376(서)·1270_376(동)에 걸치는 북한산 주변 영역 */
const BOUNDS = { south: 37.62, west: 126.95, north: 37.69, east: 127.05 };

const MANIFEST: TrailTileManifest = {
  version: 1,
  builtAt: '2026-12-03T13:00:00.000Z',
  osmTimestamp: '2026-12-02T21:21:00.000Z',
  kfsReferenceDate: '2016-12-31',
  license: 'ODbL-1.0',
  attribution: '© OpenStreetMap contributors, 산림청',
  coverage: { south: 33, west: 124.5, north: 38.7, east: 132 },
  // 1269_377은 영역과 겹치지 않는다, 1270_376은 매니페스트에 없다(빈 칸)
  cells: ['1269_376', '1269_377'],
};

/** 칸 경계를 넘는 길(양쪽 칸에 들어 있다), 영역 밖 길, 영역 안·밖 POI */
const SHARED_TRAIL = {
  id: 'way/1',
  kind: TrailKind.PATH,
  name: '경계 길',
  points: [
    { lng: 126.99, lat: 37.65 },
    { lng: 127.01, lat: 37.66 },
  ],
  nodeIds: ['11', '12'],
};
const FAR_TRAIL = {
  id: 'way/2',
  kind: TrailKind.TRACK,
  points: [
    { lng: 126.91, lat: 37.61 },
    { lng: 126.92, lat: 37.615 },
  ],
  nodeIds: ['21', '22'],
};
const KFS_TRAIL = {
  id: 'kfs/113050202/27058/0',
  kind: TrailKind.PATH,
  points: [
    { lng: 127.01, lat: 37.66 },
    { lng: 126.98, lat: 37.67 },
  ],
  nodeIds: ['12', 'kfs:37.670000,126.980000'],
};
const INSIDE_PEAK = { id: 'node/9', kind: PoiKind.PEAK, name: '백운대', point: { lng: 126.977, lat: 37.6588 } };
const OUTSIDE_SPRING = { id: 'node/10', kind: PoiKind.SPRING, point: { lng: 126.93, lat: 37.61 } };

const WEST_TILE = encodeTrailTile({
  trails: [SHARED_TRAIL, FAR_TRAIL, KFS_TRAIL],
  pois: [INSIDE_PEAK, OUTSIDE_SPRING],
  builtAt: MANIFEST.builtAt,
});
const NORTH_TILE = encodeTrailTile({ trails: [SHARED_TRAIL], pois: [], builtAt: MANIFEST.builtAt });

const OVERPASS_RESPONSE = {
  elements: [
    {
      type: 'way',
      id: 77,
      nodes: [1, 2],
      geometry: [
        { lat: 35.1, lon: 139.1 },
        { lat: 35.2, lon: 139.2 },
      ],
      tags: { highway: 'path' },
    },
  ],
};

interface HttpCall {
  url: string;
  options: HttpRequestOptions;
}

const FAKE_CLOCK: ClockPort = {
  now: () => Date.now(),
  delay: async (ms) => {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  },
};

const createFakeCache = () => {
  const entries = new Map<string, { savedAt: number; value: unknown }>();
  const cache: CachePort = {
    read: async <T>(key: string, maxAgeMs: number, guard: CacheGuard<T>): Promise<T | null> => {
      const entry = entries.get(key);

      if (!entry || Date.now() - entry.savedAt > maxAgeMs || !guard(entry.value)) {
        return null;
      }

      return entry.value;
    },
    write: async (key, value) => {
      entries.set(key, { savedAt: Date.now(), value: structuredClone(value) });
    },
  };

  return { cache, entries };
};

const PLANS: PlanRepository = { readAll: async () => [], write: async () => undefined, remove: async () => undefined };

const defaultRespond = async (url: string): Promise<unknown> => {
  if (url === MANIFEST_URL) {
    return MANIFEST;
  }

  if (url === `${BASE_URL}1269_376.json`) {
    return WEST_TILE;
  }

  if (url === `${BASE_URL}1269_377.json`) {
    return NORTH_TILE;
  }

  if (url === OVERPASS_ENDPOINT) {
    return OVERPASS_RESPONSE;
  }

  throw new Error(`예상하지 못한 요청: ${url}`);
};

const setUp = (
  respond: (url: string) => Promise<unknown> = defaultRespond,
  trailTileBaseUrl: string | null = BASE_URL,
) => {
  const calls: HttpCall[] = [];
  const http: HttpPort = {
    fetchJson: async (url, options = {}) => {
      calls.push({ url, options });

      return respond(url);
    },
  };
  const { cache, entries } = createFakeCache();
  const gateway = createHikeDataGateway({
    http,
    cache,
    plans: PLANS,
    overpassEndpoints: [OVERPASS_ENDPOINT],
    clock: FAKE_CLOCK,
    trailTileBaseUrl,
  });

  return { gateway, calls, entries };
};

describe('국내 등산로 타일 조회 (F17)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START_TIME);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('매니페스트를 받고, 영역과 겹치면서 매니페스트에 있는 칸만 요청한다', async () => {
    const { gateway, calls } = setUp();

    await gateway.fetchTrailNetwork(BOUNDS);

    expect(calls.map((call) => call.url)).toEqual([MANIFEST_URL, `${BASE_URL}1269_376.json`]);
    expect(calls.every((call) => call.options.method === undefined || call.options.method === 'GET')).toBe(true);
    expect(calls.every((call) => call.options.timeoutMs === 20_000)).toBe(true);
  });

  it('합치기: id 중복 제거, 영역과 겹치는 길과 영역 안 POI만 남긴다', async () => {
    const { gateway } = setUp();

    const network = await gateway.fetchTrailNetwork(BOUNDS);

    expect(network.trails.map((trail) => trail.id)).toEqual(['way/1', 'kfs/113050202/27058/0']);
    expect(network.pois.map((poi) => poi.id)).toEqual(['node/9']);
    expect(network.trails[1]?.nodeIds).toEqual(['12', 'kfs:37.670000,126.980000']);
    expect(network.bounds).toEqual(BOUNDS);
    expect(network.fetchedAt).toBe(new Date(START_TIME).toISOString());
  });

  it('여러 칸에 같은 길이 있으면 한 번만 넣는다', async () => {
    const { gateway } = setUp();

    const network = await gateway.fetchTrailNetwork({ south: 37.64, west: 126.95, north: 37.72, east: 126.99 });

    expect(network.trails.filter((trail) => trail.id === 'way/1')).toHaveLength(1);
  });

  it('캐시: 매니페스트 1일, 칸 7일 (키에 builtAt 포함)', async () => {
    const { gateway, calls, entries } = setUp();

    await gateway.fetchTrailNetwork(BOUNDS);

    expect([...entries.keys()].sort()).toEqual([
      `trail-tiles:v1:${MANIFEST.builtAt}:1269_376`,
      'trail-tiles:v1:manifest',
    ]);

    await gateway.fetchTrailNetwork(BOUNDS);
    expect(calls).toHaveLength(2);

    vi.setSystemTime(START_TIME + DAY_MS + HOUR_MS);
    await gateway.fetchTrailNetwork(BOUNDS);
    expect(calls.map((call) => call.url).slice(2)).toEqual([MANIFEST_URL]);

    vi.setSystemTime(START_TIME + 8 * DAY_MS);
    await gateway.fetchTrailNetwork(BOUNDS);
    expect(calls.map((call) => call.url).slice(3)).toEqual([MANIFEST_URL, `${BASE_URL}1269_376.json`]);
  });

  it('같은 영역의 동시 요청은 하나로 합친다', async () => {
    const { gateway, calls } = setUp();

    const [first, second] = await Promise.all([gateway.fetchTrailNetwork(BOUNDS), gateway.fetchTrailNetwork(BOUNDS)]);

    expect(second).toEqual(first);
    expect(calls).toHaveLength(2);
  });

  it('영역 중심이 범위 밖이면 매니페스트 없이 바로 Overpass로 조회한다', async () => {
    const { gateway, calls } = setUp();

    const network = await gateway.fetchTrailNetwork({ south: 35.1, west: 139.1, north: 35.18, east: 139.2 });

    expect(calls.map((call) => call.url)).toEqual([OVERPASS_ENDPOINT]);
    expect(network.trails.map((trail) => trail.id)).toEqual(['way/77']);
  });

  it('기준 주소가 없으면 Overpass만 쓴다', async () => {
    const { gateway, calls } = setUp(defaultRespond, null);

    await gateway.fetchTrailNetwork(BOUNDS);

    expect(calls.map((call) => call.url)).toEqual([OVERPASS_ENDPOINT]);
  });

  it('타일 기준 주소가 있을 때만 hasTrailTiles가 true (F24 화면 영역 조회 여부)', () => {
    expect(setUp().gateway.hasTrailTiles()).toBe(true);
    expect(setUp(defaultRespond, null).gateway.hasTrailTiles()).toBe(false);
    expect(setUp(defaultRespond, '').gateway.hasTrailTiles()).toBe(false);
  });

  it('겹치는 칸이 매니페스트에 하나도 없으면 칸을 요청하지 않고 빈 결과', async () => {
    const { gateway, calls } = setUp();

    const network = await gateway.fetchTrailNetwork({ south: 33.5, west: 125.2, north: 33.55, east: 125.25 });

    expect(calls.map((call) => call.url)).toEqual([MANIFEST_URL]);
    expect(network.trails).toEqual([]);
    expect(network.pois).toEqual([]);
  });

  it('매니페스트 요청이 실패하면 기존 문구로 던지고 Overpass로 넘어가지 않는다', async () => {
    const { gateway, calls } = setUp(async (url) => {
      if (url === MANIFEST_URL) {
        throw new Error('HTTP 503');
      }

      return defaultRespond(url);
    });

    await expect(gateway.fetchTrailNetwork(BOUNDS)).rejects.toThrow(FETCH_ERROR);
    expect(calls.map((call) => call.url)).toEqual([MANIFEST_URL]);
  });

  it('매니페스트 형식이 틀리면 실패', async () => {
    const { gateway } = setUp(async (url) => (url === MANIFEST_URL ? { version: 9 } : defaultRespond(url)));

    await expect(gateway.fetchTrailNetwork(BOUNDS)).rejects.toThrow(FETCH_ERROR);
  });

  it('칸 요청이 실패하거나 형식이 틀리면 실패하고 그 칸을 캐시하지 않는다', async () => {
    const broken = setUp(async (url) => (url.endsWith('1269_376.json') ? { v: 1, t: 'x', p: [] } : defaultRespond(url)));

    await expect(broken.gateway.fetchTrailNetwork(BOUNDS)).rejects.toThrow(FETCH_ERROR);
    expect([...broken.entries.keys()]).toEqual(['trail-tiles:v1:manifest']);

    const failing = setUp(async (url) => {
      if (url.endsWith('1269_376.json')) {
        throw new Error('HTTP 404');
      }

      return defaultRespond(url);
    });

    await expect(failing.gateway.fetchTrailNetwork(BOUNDS)).rejects.toThrow(FETCH_ERROR);
  });

  it('잘못된 영역은 요청 전에 거부한다', async () => {
    const { gateway, calls } = setUp();

    await expect(gateway.fetchTrailNetwork({ south: 37, west: 126, north: 38, east: 127 })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('범위 밖 조회는 타일 서버가 죽어 있어도 Overpass로 된다', async () => {
    const { gateway } = setUp(async (url) => {
      if (url.startsWith(BASE_URL)) {
        throw new Error('HTTP 503');
      }

      return defaultRespond(url);
    });

    const network = await gateway.fetchTrailNetwork({ south: 35.1, west: 139.1, north: 35.18, east: 139.2 });

    expect(network.trails.map((trail) => trail.id)).toEqual(['way/77']);
  });

  it('실패 원인을 cause로 남긴다 (문구는 그대로)', async () => {
    const original = new Error('HTTP 503');
    const { gateway } = setUp(async (url) => {
      if (url === MANIFEST_URL) {
        throw original;
      }

      return defaultRespond(url);
    });

    const error = await gateway.fetchTrailNetwork(BOUNDS).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(FETCH_ERROR);
    expect((error as Error).cause).toBeDefined();
  });

  it('캐시된 칸이 형식은 맞지만 디코딩에 실패하면 다시 받는다', async () => {
    const { gateway, calls, entries } = setUp();

    await gateway.fetchTrailNetwork(BOUNDS);
    entries.set(`trail-tiles:v1:${MANIFEST.builtAt}:1269_376`, {
      savedAt: Date.now(),
      value: { v: 1, b: MANIFEST.builtAt, t: [{ i: 'way/1', k: 'road', c: [127, 37, 127.1, 37.1], d: [1, 2] }], p: [] },
    });

    const network = await gateway.fetchTrailNetwork(BOUNDS);

    expect(calls.map((call) => call.url).slice(2)).toEqual([`${BASE_URL}1269_376.json`]);
    expect(network.trails).toHaveLength(2);
  });
});

describe('재배포 뒤 오래된 매니페스트 (F17)', () => {
  const NEW_BUILT_AT = '2026-12-10T13:00:00.000Z';
  const NEW_MANIFEST: TrailTileManifest = { ...MANIFEST, builtAt: NEW_BUILT_AT, cells: ['1269_377'] };
  const NEW_WEST_TILE = encodeTrailTile({ trails: [SHARED_TRAIL], pois: [], builtAt: NEW_BUILT_AT });
  const NEW_NORTH_TILE = encodeTrailTile({ trails: [SHARED_TRAIL], pois: [INSIDE_PEAK], builtAt: NEW_BUILT_AT });
  /** 칸 1269_376·1269_377 모두에 걸치는 영역 */
  const TALL_BOUNDS = { south: 37.64, west: 126.95, north: 37.72, east: 126.99 };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START_TIME);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** build 값에 따라 이전·새 빌드를 서빙한다. 새 빌드에는 1269_376이 없다 */
  const createServer = () => {
    const state = { build: 'old' };
    const respond = async (url: string): Promise<unknown> => {
      if (state.build === 'old') {
        return defaultRespond(url);
      }

      if (url === MANIFEST_URL) {
        return NEW_MANIFEST;
      }

      if (url === `${BASE_URL}1269_377.json`) {
        return NEW_NORTH_TILE;
      }

      if (url === `${BASE_URL}1269_376.json`) {
        throw new Error('HTTP 404');
      }

      return defaultRespond(url);
    };

    return { state, respond };
  };

  it('칸의 빌드 시각(b)이 매니페스트와 다르면 매니페스트를 캐시 없이 한 번 다시 받고 새 빌드로 조회한다', async () => {
    const server = createServer();
    const { gateway, calls, entries } = setUp(server.respond);

    // 빈 칸 영역으로 이전 매니페스트만 캐시해 둔다
    await gateway.fetchTrailNetwork({ south: 33.5, west: 125.2, north: 33.55, east: 125.25 });
    server.state.build = 'new';
    vi.setSystemTime(START_TIME + HOUR_MS);

    const network = await gateway.fetchTrailNetwork({ south: 37.71, west: 126.95, north: 37.75, east: 126.99 });

    expect(calls.map((call) => call.url).slice(1)).toEqual([
      `${BASE_URL}1269_377.json`,
      MANIFEST_URL,
      `${BASE_URL}1269_377.json`,
    ]);
    expect(network.pois.map((poi) => poi.id)).toEqual([]);
    expect(entries.has(`trail-tiles:v1:${MANIFEST.builtAt}:1269_377`)).toBe(false);
    expect(entries.has(`trail-tiles:v1:${NEW_BUILT_AT}:1269_377`)).toBe(true);
  });

  it('오래된 매니페스트에만 있는 칸이 404면 매니페스트를 다시 받아 남은 칸으로 조회한다', async () => {
    const server = createServer();
    const { gateway, calls } = setUp(server.respond);

    await gateway.fetchTrailNetwork({ south: 33.5, west: 125.2, north: 33.55, east: 125.25 });
    server.state.build = 'new';
    vi.setSystemTime(START_TIME + HOUR_MS);

    const network = await gateway.fetchTrailNetwork(TALL_BOUNDS);

    expect(calls.filter((call) => call.url === MANIFEST_URL)).toHaveLength(2);
    expect(network.trails.map((trail) => trail.id)).toEqual(['way/1']);
    expect(NEW_WEST_TILE.b).toBe(NEW_BUILT_AT);
  });

  it('다시 받은 매니페스트로도 실패하면 기존 문구로 던진다 (재시도는 한 번만)', async () => {
    const { gateway, calls } = setUp(async (url) => {
      if (url === `${BASE_URL}1269_376.json`) {
        throw new Error('HTTP 500');
      }

      return defaultRespond(url);
    });

    await expect(gateway.fetchTrailNetwork(BOUNDS)).rejects.toThrow(FETCH_ERROR);
    expect(calls.filter((call) => call.url === MANIFEST_URL)).toHaveLength(2);
    expect(calls.filter((call) => call.url === `${BASE_URL}1269_376.json`)).toHaveLength(2);
  });
});
