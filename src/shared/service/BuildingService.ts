import {
  MAX_BUILDINGS,
  countResponseElements,
  parseBuildingResponse,
} from '../domain/overpass/BuildingParser';
import {
  buildBuildingQuery,
  formatBuildingPathKey,
  prepareBuildingPath,
} from '../domain/overpass/BuildingQuery';
import type { BuildingQueryResult } from '../model/BuildingQueryResult';
import type { GeoPoint } from '../model/GeoPoint';
import { MIN_CLOSED_RING_POINTS } from '../model/GeometryLimits';
import type { CachePort } from '../port/CachePort';
import { InFlightRegistry } from '../util/InFlightRegistry';
import { computeSha256Hex } from '../util/Sha256';
import { isRecord } from '../util/TypeGuard';
import type { OverpassClient } from './OverpassService';

const REQUEST_TIMEOUT_MS = 30_000;
/** Overpass 서버 측 실행 제한 (초). 클라이언트 타임아웃보다 짧게 둔다 */
const SERVER_TIMEOUT_SECONDS = 25;
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_ERROR_MESSAGE = '건물 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
/** 경로 양쪽 버퍼 반경 (m) */
const BUILDING_RADIUS_METERS = 300;
/** 결과 형식을 바꾸면(목록 → { buildings, isTruncated }) 접두사를 올려 예전 캐시와 섞이지 않게 한다 */
const CACHE_KEY_PREFIX = 'buildings:v2:path:';
const MIN_QUERY_PATH_POINTS = 2;
const IN_FLIGHT_FALLBACK_PREFIX = 'buildings:raw:';
const EMPTY_RESULT: BuildingQueryResult = { buildings: [], isTruncated: false };

const isRingPoint = (value: unknown): boolean =>
  isRecord(value) && Number.isFinite(value.lng) && Number.isFinite(value.lat);

const isBuilding = (building: unknown): boolean =>
  isRecord(building) &&
  typeof building.id === 'string' &&
  (building.name === undefined || typeof building.name === 'string') &&
  typeof building.height === 'number' &&
  Number.isFinite(building.height) &&
  Array.isArray(building.ring) &&
  building.ring.length >= MIN_CLOSED_RING_POINTS &&
  building.ring.every(isRingPoint);

/** 캐시에서 읽은 값이 BuildingQueryResult 형식인지 확인한다 */
const isBuildingQueryResult = (value: unknown): value is BuildingQueryResult =>
  isRecord(value) &&
  typeof value.isTruncated === 'boolean' &&
  Array.isArray(value.buildings) &&
  value.buildings.length <= MAX_BUILDINGS &&
  value.buildings.every(isBuilding);

/**
 * 단순화·반올림된 경로의 SHA-256 해시 (경로 문자열이 길어도 키 길이가 일정하다).
 * Web Crypto가 없어 해시를 만들 수 없으면 null — 캐시 없이 조회한다 (데스크탑의 기존 캐시 키는 그대로다).
 */
export const createBuildingCacheKey = async (path: GeoPoint[]): Promise<string | null> => {
  const hash = await computeSha256Hex(formatBuildingPathKey(path));

  return hash === null ? null : `${CACHE_KEY_PREFIX}${BUILDING_RADIUS_METERS}:${hash}`;
};

interface BuildingServiceOptions {
  overpass: OverpassClient;
  cache: CachePort;
}

/** OSM Overpass에서 경로 양쪽 300 m 안의 건물 외곽선을 조회한다 (캐시 7일, 최대 3000동) */
export class BuildingService {
  private readonly overpass: OverpassClient;

  private readonly cache: CachePort;

  /** 같은 경로의 동시 요청은 하나로 합친다 */
  private readonly inFlight = new InFlightRegistry<BuildingQueryResult>();

  constructor({ overpass, cache }: BuildingServiceOptions) {
    this.overpass = overpass;
    this.cache = cache;
  }

  /** path는 validateBuildingPath로 검증된 2점 이상·300 km 이하 경로 */
  fetchBuildings = async (path: GeoPoint[]): Promise<BuildingQueryResult> => {
    const prepared = prepareBuildingPath(path);

    // 모든 점이 반올림 후 한 점으로 모이면 경로라고 볼 수 없으므로 질의하지 않는다
    if (prepared.length < MIN_QUERY_PATH_POINTS) {
      return EMPTY_RESULT;
    }

    const cacheKey = await createBuildingCacheKey(prepared);
    // 해시가 없으면 경로 문자열 자체로 동시 요청만 합친다 (메모리 안에서만 쓰는 키)
    const inFlightKey = cacheKey ?? `${IN_FLIGHT_FALLBACK_PREFIX}${formatBuildingPathKey(prepared)}`;

    return this.inFlight.run(inFlightKey, async () => this.loadBuildings(prepared, cacheKey));
  };

  /** cacheKey가 null이면 캐시를 읽거나 쓰지 않는다 */
  private loadBuildings = async (path: GeoPoint[], cacheKey: string | null): Promise<BuildingQueryResult> => {
    const cached =
      cacheKey === null ? null : await this.cache.read(cacheKey, CACHE_MAX_AGE_MS, isBuildingQueryResult);

    if (cached) {
      return cached;
    }

    const query = buildBuildingQuery(path, {
      radiusMeters: BUILDING_RADIUS_METERS,
      maxCount: MAX_BUILDINGS,
      timeoutSeconds: SERVER_TIMEOUT_SECONDS,
    });
    const json = await this.overpass.request(query, FETCH_ERROR_MESSAGE, REQUEST_TIMEOUT_MS);
    // 파싱 후 개수가 아니라 원시 원소 수로 판정한다 (열린 링 등 버려진 원소도 질의 상한을 채운다)
    const result: BuildingQueryResult = {
      buildings: parseBuildingResponse(json),
      isTruncated: countResponseElements(json) >= MAX_BUILDINGS,
    };

    if (cacheKey !== null) {
      await this.cache.write(cacheKey, result, CACHE_MAX_AGE_MS);
    }

    return result;
  };
}
