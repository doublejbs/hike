import { parseOverpassResponse } from '../domain/overpass/OverpassParser';
import type { BoundingBox } from '../model/BoundingBox';
import type { TrailNetwork } from '../model/TrailNetwork';
import type { CachePort } from '../port/CachePort';
import type { ClockPort } from '../port/ClockPort';
import { HttpMethod } from '../port/HttpMethod';
import type { HttpPort } from '../port/HttpPort';
import { runHedged } from '../util/HedgedRequest';
import { InFlightRegistry } from '../util/InFlightRegistry';
import { isRecord } from '../util/TypeGuard';

const DEFAULT_TIMEOUT_MS = 45_000;
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_ERROR_MESSAGE = '등산로 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';

/**
 * 마지막으로 보낸 요청 뒤 이 시간(ms)이 지나도록 성공한 응답이 없으면 다음 미러에도 요청을 보낸다.
 * Overpass는 평소 10–30초 걸리므로 너무 짧으면 거의 항상 중복 요청이 된다.
 */
const HEDGE_STAGGER_MS = 15_000;

interface OverpassClientOptions {
  http: HttpPort;
  /** 시도 순서대로 나열한 미러 */
  endpoints: string[];
  /** 테스트에서 줄인다. 기본 15초 */
  staggerMs?: number;
}

/** 200 응답이지만 서버 측 타임아웃·메모리 초과로 결과가 잘린 경우 (remark에 오류 기록) */
const isRuntimeError = (json: unknown): boolean =>
  !isRecord(json) || (typeof json.remark === 'string' && /error/i.test(json.remark));

/** Overpass 미러 묶음에 질의한다 (등산로·건물 서비스가 공유) */
export class OverpassClient {
  private readonly http: HttpPort;

  private readonly endpoints: string[];

  private readonly staggerMs: number;

  constructor({ http, endpoints, staggerMs = HEDGE_STAGGER_MS }: OverpassClientOptions) {
    this.http = http;
    this.endpoints = endpoints;
    this.staggerMs = staggerMs;
  }

  /**
   * 미러에 시차 헤징으로 요청한다: 첫 미러에 보내고, 15초 안에 성공한 응답이 없으면 앞선 요청은 그대로 두고 다음 미러에도 보낸다.
   * 요청이 실패(429·504 등 비정상 응답, 타임아웃, 네트워크 오류, 잘린 결과)하면 15초를 기다리지 않고 바로 다음 미러로 넘어간다.
   * 가장 먼저 성공한 응답을 쓰고 진행 중인 나머지 요청은 취소한다. 모두 실패하면 errorMessage로 던진다.
   */
  request = async (
    query: string,
    errorMessage: string,
    timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ): Promise<unknown> => {
    const body = new URLSearchParams({ data: query }).toString();
    const tasks = this.endpoints.map((endpoint) => async (signal: AbortSignal): Promise<unknown> => {
      const json = await this.http.fetchJson(endpoint, {
        method: HttpMethod.POST,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body,
        timeoutMs,
        signal,
      });

      if (isRuntimeError(json)) {
        throw new Error(`Overpass 실행 오류: ${endpoint}`);
      }

      return json;
    });

    try {
      return await runHedged({ tasks, staggerMs: this.staggerMs });
    } catch {
      throw new Error(errorMessage);
    }
  };
}

const roundCoordinate = (value: number): number => Math.round(value * 1000) / 1000;

/** 캐시 키·동시 요청 합치기용으로 좌표를 소수 셋째 자리(약 100 m)로 반올림한다 */
const roundBounds = (bounds: BoundingBox): BoundingBox => ({
  south: roundCoordinate(bounds.south),
  west: roundCoordinate(bounds.west),
  north: roundCoordinate(bounds.north),
  east: roundCoordinate(bounds.east),
});

const buildQuery = (bounds: BoundingBox): string => {
  const bbox = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;

  return [
    '[out:json][timeout:40];',
    '(',
    `  way["highway"~"^(path|footway|track|steps)$"](${bbox});`,
    `  node["natural"~"^(peak|spring)$"](${bbox});`,
    `  node["tourism"~"^(alpine_hut|wilderness_hut|viewpoint|information)$"](${bbox});`,
    `  node["amenity"~"^(shelter|drinking_water|parking)$"](${bbox});`,
    ');',
    'out geom qt;',
  ].join('\n');
};

const isBoundingBox = (value: unknown): value is BoundingBox =>
  isRecord(value) &&
  typeof value.south === 'number' &&
  typeof value.west === 'number' &&
  typeof value.north === 'number' &&
  typeof value.east === 'number';

/** 캐시에서 읽은 값이 TrailNetwork 형식인지 확인한다 (등산로·POI 원소는 최소 필드만 검사) */
const isTrailNetwork = (value: unknown): value is TrailNetwork =>
  isRecord(value) &&
  isBoundingBox(value.bounds) &&
  typeof value.fetchedAt === 'string' &&
  Array.isArray(value.trails) &&
  value.trails.every(
    (trail) => isRecord(trail) && typeof trail.id === 'string' && Array.isArray(trail.points),
  ) &&
  Array.isArray(value.pois) &&
  value.pois.every((poi) => isRecord(poi) && typeof poi.id === 'string' && isRecord(poi.point));

interface OverpassServiceOptions {
  overpass: OverpassClient;
  cache: CachePort;
  clock: ClockPort;
}

/** OSM Overpass에서 영역 내 등산로·POI를 조회한다 (캐시 7일) */
export class OverpassService {
  private readonly overpass: OverpassClient;

  private readonly cache: CachePort;

  private readonly clock: ClockPort;

  /** 같은 영역의 동시 요청은 하나로 합친다 */
  private readonly inFlight = new InFlightRegistry<TrailNetwork>();

  constructor({ overpass, cache, clock }: OverpassServiceOptions) {
    this.overpass = overpass;
    this.cache = cache;
    this.clock = clock;
  }

  /** bounds는 validateBoundingBox로 검증된 영역 */
  fetchTrailNetwork = async (bounds: BoundingBox): Promise<TrailNetwork> => {
    const rounded = roundBounds(bounds);
    const cacheKey = `overpass:${rounded.south},${rounded.west},${rounded.north},${rounded.east}`;

    return this.inFlight.run(cacheKey, async () => this.loadTrailNetwork(rounded, cacheKey));
  };

  private loadTrailNetwork = async (rounded: BoundingBox, cacheKey: string): Promise<TrailNetwork> => {
    const cached = await this.cache.read(cacheKey, CACHE_MAX_AGE_MS, isTrailNetwork);

    if (cached) {
      return cached;
    }

    const json = await this.overpass.request(buildQuery(rounded), FETCH_ERROR_MESSAGE);
    const { trails, pois } = parseOverpassResponse(json);
    const network: TrailNetwork = {
      bounds: rounded,
      trails,
      pois,
      fetchedAt: new Date(this.clock.now()).toISOString(),
    };

    await this.cache.write(cacheKey, network, CACHE_MAX_AGE_MS);

    return network;
  };
}
