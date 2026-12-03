import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { CacheGuard, CachePort } from '@shared/port/CachePort';
import type { ClockPort } from '@shared/port/ClockPort';
import type { HttpPort, HttpRequestOptions } from '@shared/port/HttpPort';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { MAX_BUILDINGS } from '@shared/domain/overpass/BuildingParser';
import { createBuildingCacheKey } from '@shared/service/BuildingService';
import { MIN_GEOCODE_INTERVAL_MS } from '@shared/service/GeocodeService';
import { createHikeDataGateway } from '@shared/service/HikeDataGateway';
import { SupersededRequestError } from '@shared/service/SupersededRequestError';
import { prepareBuildingPath } from '@shared/domain/overpass/BuildingQuery';

const START_TIME = Date.parse('2026-12-03T00:00:00Z');
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const OVERPASS_ENDPOINT = 'https://overpass.example/api/interpreter';
const BOUNDS = { south: 37.6, west: 126.95, north: 37.7, east: 127.05 };
const SUMMIT = { lng: 126.977, lat: 37.6588 };

interface HttpCall {
  url: string;
  options: HttpRequestOptions;
}

/** 요청을 기록하고 url별 응답을 돌려주는 가짜 HTTP */
const createFakeHttp = (respond: (url: string, options: HttpRequestOptions) => Promise<unknown>) => {
  const calls: HttpCall[] = [];
  const http: HttpPort = {
    fetchJson: async (url, options = {}) => {
      calls.push({ url, options });

      return respond(url, options);
    },
  };

  return { http, calls };
};

/** 저장 시각을 가짜 시계로 기록하는 메모리 캐시 (디스크 캐시와 같은 만료 판정) */
const createFakeCache = (clock: ClockPort) => {
  const entries = new Map<string, { savedAt: number; value: unknown }>();
  const cache: CachePort = {
    read: async <T>(key: string, maxAgeMs: number, guard: CacheGuard<T>): Promise<T | null> => {
      const entry = entries.get(key);

      if (!entry || clock.now() - entry.savedAt > maxAgeMs || !guard(entry.value)) {
        return null;
      }

      return entry.value;
    },
    write: async (key, value) => {
      entries.set(key, { savedAt: clock.now(), value: structuredClone(value) });
    },
  };

  return { cache, entries };
};

const createFakePlans = () => {
  const stored = new Map<string, unknown>();
  const plans: PlanRepository = {
    readAll: async () => [...stored.values()],
    write: async (plan) => {
      stored.set(plan.id, plan);
    },
    remove: async (id) => {
      stored.delete(id);
    },
  };

  return { plans, stored };
};

/** vi 가짜 타이머와 같은 시간을 쓰는 시계 */
const FAKE_CLOCK: ClockPort = {
  now: () => Date.now(),
  delay: async (ms) => {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  },
};

const OPEN_METEO_RESPONSE = {
  elevation: 830,
  hourly: {
    time: ['2026-12-03T00:00', '2026-12-03T01:00'],
    temperature_2m: [-3, -4],
    weather_code: [1, 2],
  },
};

const OVERPASS_TRAIL_RESPONSE = {
  elements: [
    {
      type: 'way',
      id: 1,
      tags: { highway: 'path', name: '백운대길' },
      nodes: [11, 12],
      geometry: [
        { lat: 37.65, lon: 126.97 },
        { lat: 37.66, lon: 126.98 },
      ],
    },
  ],
};

const createBuildingElement = (id: number, building = 'yes', isClosed = true) => {
  const ring = [
    { lat: 37.65, lon: 126.97 },
    { lat: 37.65, lon: 126.971 },
    { lat: 37.651, lon: 126.971 },
    { lat: 37.65, lon: isClosed ? 126.97 : 126.9705 },
  ];

  return { type: 'way', id, tags: { building }, geometry: ring };
};

const createPlan = (overrides: Partial<RoutePlan> = {}): RoutePlan => ({
  id: 'plan_1',
  name: '북한산 백운대',
  mountain: { id: 'bukhansan', name: '북한산', elevation: 836, region: '서울', summit: SUMMIT },
  waypoints: [SUMMIT],
  path: [{ ...SUMMIT, elevation: 836 }],
  departure: '2026-12-05T07:00:00+09:00',
  memo: '',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

const setUpGateway = (respond: (url: string, options: HttpRequestOptions) => Promise<unknown>) => {
  const { http, calls } = createFakeHttp(respond);
  const { cache, entries } = createFakeCache(FAKE_CLOCK);
  const { plans, stored } = createFakePlans();
  const gateway = createHikeDataGateway({
    http,
    cache,
    plans,
    overpassEndpoints: [OVERPASS_ENDPOINT],
    clock: FAKE_CLOCK,
  });

  return { gateway, calls, entries, stored };
};

describe('HikeDataGateway (공용 서비스 + 가짜 포트)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START_TIME);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('기상: 캐시 적중이면 다시 요청하지 않고, 30분이 지나면 만료되어 다시 요청한다', async () => {
    const { gateway, calls } = setUpGateway(async () => OPEN_METEO_RESPONSE);

    const first = await gateway.fetchWeather(SUMMIT, 836);
    const second = await gateway.fetchWeather(SUMMIT, 836);

    expect(calls).toHaveLength(1);
    expect(second).toEqual(first);
    expect(first.fetchedAt).toBe(new Date(START_TIME).toISOString());
    expect(first.hours[0]?.time).toBe('2026-12-03T00:00:00.000Z');

    vi.setSystemTime(START_TIME + 31 * MINUTE_MS);
    await gateway.fetchWeather(SUMMIT, 836);

    expect(calls).toHaveLength(2);
  });

  it('기상: 캐시 키와 요청 좌표의 자릿수가 같다 (같은 칸의 다른 지점이 다른 지점 예보를 받지 않는다)', async () => {
    const { gateway, calls } = setUpGateway(async () => OPEN_METEO_RESPONSE);

    await gateway.fetchWeather({ lng: 126.977, lat: 37.6588 }, 836);
    await gateway.fetchWeather({ lng: 126.9812, lat: 37.6551 }, 836);

    // 두 지점은 같은 0.01° 칸이므로 한 번만 요청하고, 그 요청은 칸 좌표(소수 2자리)로 보낸다
    expect(calls).toHaveLength(1);

    const params = new URL(calls[0]!.url).searchParams;

    expect([params.get('latitude'), params.get('longitude'), params.get('elevation')]).toEqual([
      '37.66',
      '126.98',
      '836',
    ]);

    // 고도도 키와 요청이 같은 값이다 (836 m와 870 m는 다른 요청)
    await gateway.fetchWeather({ lng: 126.977, lat: 37.6588 }, 870);
    expect(calls).toHaveLength(2);
    expect(new URL(calls[1]!.url).searchParams.get('elevation')).toBe('870');
  });

  it('등산로: 같은 영역의 동시 요청은 한 번만 보내고(in-flight 합치기), 7일 캐시를 쓴다', async () => {
    const { gateway, calls } = setUpGateway(async () => OVERPASS_TRAIL_RESPONSE);

    const [first, second] = await Promise.all([
      gateway.fetchTrailNetwork(BOUNDS),
      gateway.fetchTrailNetwork(BOUNDS),
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.options.method).toBe('POST');
    expect(first.trails).toHaveLength(1);
    expect(second).toBe(first);

    vi.setSystemTime(START_TIME + 6 * DAY_MS);
    await gateway.fetchTrailNetwork(BOUNDS);
    expect(calls).toHaveLength(1);

    vi.setSystemTime(START_TIME + 8 * DAY_MS);
    await gateway.fetchTrailNetwork(BOUNDS);
    expect(calls).toHaveLength(2);
  });

  it('형식이 맞지 않는 캐시 값은 타입 가드에서 걸러 미스로 처리한다', async () => {
    const { gateway, calls, entries } = setUpGateway(async () => OPEN_METEO_RESPONSE);

    await gateway.fetchWeather(SUMMIT, 836);

    for (const [key, entry] of entries) {
      entries.set(key, { ...entry, value: { elevation: 'x', hours: 'broken' } });
    }

    await gateway.fetchWeather(SUMMIT, 836);
    expect(calls).toHaveLength(2);
  });

  it('조회 실패는 한글 메시지로 던진다', async () => {
    const { gateway } = setUpGateway(async () => {
      throw new Error('HTTP 503');
    });

    await expect(gateway.fetchWeather(SUMMIT)).rejects.toThrow('기상 예보를 불러오지 못했습니다');
    await expect(gateway.fetchTrailNetwork(BOUNDS)).rejects.toThrow('등산로 데이터를 불러오지 못했습니다');
  });

  it('API 경계에서 입력을 검증하고, 잘못된 값이면 요청하지 않는다', async () => {
    const { gateway, calls } = setUpGateway(async () => OVERPASS_TRAIL_RESPONSE);

    await expect(gateway.fetchTrailNetwork({ south: 37, west: 126, north: 38, east: 127 })).rejects.toThrow(
      '조회 영역이 너무 넓습니다',
    );
    await expect(gateway.fetchTrailNetwork('x')).rejects.toThrow('요청 값이 올바르지 않습니다');
    await expect(gateway.fetchWeather({ lng: 200, lat: 37 })).rejects.toThrow();
    await expect(gateway.fetchWeather(SUMMIT, 99_999)).rejects.toThrow();
    await expect(gateway.searchPlace(42)).rejects.toThrow();
    await expect(gateway.fetchBuildings([{ lng: 127, lat: 37 }])).rejects.toThrow(
      '건물 조회 경로가 올바르지 않습니다',
    );
    await expect(gateway.savePlan({ ...createPlan(), path: 'x' })).rejects.toThrow();
    await expect(gateway.deletePlan('../etc')).rejects.toThrow('계획 ID 형식이 올바르지 않습니다');
    expect(calls).toHaveLength(0);
  });

  it('Nominatim: 대기 중인 검색은 최신 하나만 남기고(앞선 대기 요청은 취소), 1.1초 간격은 지킨다', async () => {
    const requestTimes: number[] = [];
    const requestQueries: string[] = [];
    const { gateway } = setUpGateway(async (url) => {
      requestTimes.push(Date.now());
      requestQueries.push(new URL(url).searchParams.get('q') ?? '');

      return [
        {
          lat: '37.6588',
          lon: '126.977',
          name: '백운대',
          display_name: '백운대, 서울',
          osm_type: 'node',
          osm_id: 1,
        },
      ];
    });

    const searches = Promise.allSettled([
      gateway.searchPlace('백운대'),
      gateway.searchPlace('인수봉'),
      gateway.searchPlace('만경대'),
      gateway.searchPlace('노적봉'),
    ]);

    await vi.advanceTimersByTimeAsync(5_000);

    const [first, second, third, last] = await searches;

    expect(first?.status).toBe('fulfilled');
    for (const superseded of [second, third]) {
      expect(superseded?.status).toBe('rejected');
      expect(superseded?.status === 'rejected' && superseded.reason instanceof SupersededRequestError).toBe(
        true,
      );
    }
    expect(last?.status).toBe('fulfilled');
    // 취소된 검색은 요청하지 않으므로 마지막 검색은 N×1.1초가 아니라 1.1초만 기다린다
    expect(requestQueries).toEqual(['백운대', '노적봉']);
    expect(requestTimes[1]! - requestTimes[0]!).toBe(MIN_GEOCODE_INTERVAL_MS);
  });

  it('Nominatim: 간격이 이미 지났으면 바로 요청한다', async () => {
    const requestTimes: number[] = [];
    const { gateway } = setUpGateway(async () => {
      requestTimes.push(Date.now());

      return [];
    });

    await gateway.searchPlace('백운대');
    vi.advanceTimersByTime(2_000);
    await gateway.searchPlace('인수봉');

    expect(requestTimes).toEqual([START_TIME, START_TIME + 2_000]);
  });

  it('빈 검색어는 요청하지 않는다', async () => {
    const { gateway, calls } = setUpGateway(async () => []);

    expect(await gateway.searchPlace('   ')).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('사진: Commons 요청에 origin=* (익명 CORS)을 넣고 결과를 캐시한다', async () => {
    const { gateway, calls } = setUpGateway(async () => ({ query: { pages: [] } }));

    expect(await gateway.fetchPhotos(BOUNDS)).toEqual([]);
    await gateway.fetchPhotos(BOUNDS);

    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).searchParams.get('origin')).toBe('*');
  });

  it('건물: building=no를 질의에서 빼고, 원시 원소 수로 상한 도달을 판정한다', async () => {
    const elements = Array.from({ length: MAX_BUILDINGS }, (_, index) =>
      // 절반은 열린 링이라 파싱에서 버려진다
      createBuildingElement(index + 1, 'yes', index % 2 === 0),
    );
    const { gateway, calls } = setUpGateway(async () => ({ elements }));
    const path = [
      { lng: 126.97, lat: 37.65 },
      { lng: 126.98, lat: 37.66 },
    ];

    const result = await gateway.fetchBuildings(path);
    const body = new URLSearchParams(calls[0]!.options.body ?? '').get('data') ?? '';

    expect(body).toContain('way["building"]["building"!="no"](around:300,');
    expect(result.buildings).toHaveLength(MAX_BUILDINGS / 2);
    expect(result.isTruncated).toBe(true);
  });

  it('건물: 상한 미만이면 잘리지 않음, 같은 경로는 캐시를 쓴다', async () => {
    const { gateway, calls } = setUpGateway(async () => ({ elements: [createBuildingElement(1)] }));
    const path = [
      { lng: 126.97, lat: 37.65 },
      { lng: 126.98, lat: 37.66 },
    ];

    expect(await gateway.fetchBuildings(path)).toMatchObject({
      isTruncated: false,
      buildings: [{ id: 'way/1' }],
    });
    await gateway.fetchBuildings(path);
    expect(calls).toHaveLength(1);
  });

  it('건물: 반올림 후 한 점으로 모이는 경로는 질의 없이 빈 결과', async () => {
    const { gateway, calls } = setUpGateway(async () => ({ elements: [createBuildingElement(1)] }));

    const result = await gateway.fetchBuildings([
      { lng: 126.970001, lat: 37.650001 },
      { lng: 126.970002, lat: 37.650002 },
    ]);

    expect(result).toEqual({ buildings: [], isTruncated: false });
    expect(calls).toHaveLength(0);
  });

  it('건물: 총길이 300 km를 넘는 경로는 한글 메시지로 거부한다', async () => {
    const { gateway, calls } = setUpGateway(async () => ({ elements: [] }));

    await expect(
      gateway.fetchBuildings([
        { lng: 126, lat: 34 },
        { lng: 126, lat: 37 },
      ]),
    ).rejects.toThrow('건물 조회 경로가 너무 깁니다. (최대 300 km)');
    expect(calls).toHaveLength(0);
  });

  it('계획: 목록은 validateRoutePlan을 통과한 것만, 알려진 필드만 돌려준다 (손상 레코드는 건너뜀)', async () => {
    const { gateway, stored } = setUpGateway(async () => null);

    stored.set('valid', { ...createPlan({ id: 'valid' }), extra: '<script>' });
    // path 배열은 맞지만 원소가 손상됨
    stored.set(
      'bad-point',
      createPlan({ id: 'bad-point', path: [{ lng: 'x', lat: 1, elevation: 1 }] as never }),
    );
    stored.set('bad-mountain', { ...createPlan({ id: 'bad-mountain' }), mountain: null });
    // 저장소 키로 쓸 수 없는 id
    stored.set('bad-id', createPlan({ id: '../etc' }));
    stored.set('not-object', 'x');

    const listed = await gateway.listPlans();

    expect(listed.map((plan) => plan.id)).toEqual(['valid']);
    expect(listed[0]).not.toHaveProperty('extra');
  });

  it('계획: 저장 시 updatedAt을 지금으로 바꾸고, 목록은 깨진 항목을 빼고 최신순', async () => {
    const { gateway, stored } = setUpGateway(async () => null);

    stored.set('broken', { id: 'broken' });
    stored.set('older', createPlan({ id: 'older', updatedAt: '2026-11-01T00:00:00Z' }));

    const saved = await gateway.savePlan(createPlan());

    expect(saved.updatedAt).toBe(new Date(START_TIME).toISOString());
    expect((await gateway.listPlans()).map((plan) => plan.id)).toEqual(['plan_1', 'older']);

    await gateway.deletePlan('plan_1');
    expect((await gateway.listPlans()).map((plan) => plan.id)).toEqual(['older']);
  });
});

describe('Overpass 시차 헤징 (가짜 HTTP)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('첫 미러가 실패하면 기다리지 않고 다음 미러로 넘어간다', async () => {
    const endpoints = ['https://a.example/api', 'https://b.example/api'];
    const { http, calls } = createFakeHttp(async (url) => {
      if (url === endpoints[0]) {
        throw new Error('HTTP 429');
      }

      return OVERPASS_TRAIL_RESPONSE;
    });
    const { cache } = createFakeCache(FAKE_CLOCK);
    const gateway = createHikeDataGateway({
      http,
      cache,
      plans: createFakePlans().plans,
      overpassEndpoints: endpoints,
      clock: FAKE_CLOCK,
    });

    const network = await gateway.fetchTrailNetwork(BOUNDS);

    expect(network.trails).toHaveLength(1);
    expect(calls.map((call) => call.url)).toEqual(endpoints);
  });
});

describe('Overpass 헤징 기본 간격', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('간격을 주지 않으면 15초 동안 응답이 없을 때 다음 미러에 요청한다', async () => {
    const endpoints = ['https://a.example/api', 'https://b.example/api'];
    const { http, calls } = createFakeHttp(async (url, options) => {
      if (url === endpoints[0]) {
        // 첫 미러는 취소될 때까지 응답하지 않는다
        return new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(new Error('취소')));
        });
      }

      return OVERPASS_TRAIL_RESPONSE;
    });
    const gateway = createHikeDataGateway({
      http,
      cache: createFakeCache(FAKE_CLOCK).cache,
      plans: createFakePlans().plans,
      overpassEndpoints: endpoints,
      clock: FAKE_CLOCK,
    });

    const network = gateway.fetchTrailNetwork(BOUNDS);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(calls.map((call) => call.url)).toEqual([endpoints[0]]);

    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((call) => call.url)).toEqual(endpoints);
    expect((await network).trails).toHaveLength(1);
    expect(calls[0]?.options.signal?.aborted).toBe(true);
  });
});

describe('건물: Web Crypto가 없을 때', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('캐시 키를 만들 수 없으면 캐시 없이 조회를 계속한다', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (array: Uint8Array) => array });

    const { gateway, calls, entries } = setUpGateway(async () => ({ elements: [createBuildingElement(1)] }));
    const path = [
      { lng: 126.97, lat: 37.65 },
      { lng: 126.98, lat: 37.66 },
    ];

    expect((await gateway.fetchBuildings(path)).buildings).toHaveLength(1);
    await gateway.fetchBuildings(path);

    expect(calls).toHaveLength(2);
    expect(entries.size).toBe(0);
  });
});

describe('건물 캐시 키', () => {
  it('단순화·반올림된 경로의 SHA-256(64자리 16진수)이고 같은 경로면 같다', async () => {
    const path = prepareBuildingPath([
      { lng: 126.97, lat: 37.65 },
      { lng: 126.98, lat: 37.66 },
    ]);
    const key = await createBuildingCacheKey(path);

    expect(key).toMatch(/^buildings:v2:path:300:[0-9a-f]{64}$/);
    expect(await createBuildingCacheKey(structuredClone(path))).toBe(key);
  });
});
