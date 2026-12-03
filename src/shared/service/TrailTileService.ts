import { roundBounds } from '../domain/geo/BoundsRounding';
import type { TrailTileContent, TrailTileData } from '../domain/trailtile/TrailTileFormat';
import {
  decodeTrailTile,
  isEncodedTrailTileShape,
  listTrailTileCellKeys,
} from '../domain/trailtile/TrailTileFormat';
import type { TrailTileManifest } from '../domain/trailtile/TrailTileManifest';
import { isTrailTileManifest, TRAIL_TILE_COVERAGE } from '../domain/trailtile/TrailTileManifest';
import type { BoundingBox } from '../model/BoundingBox';
import type { GeoPoint } from '../model/GeoPoint';
import type { Poi } from '../model/Poi';
import type { Trail } from '../model/Trail';
import type { TrailNetwork } from '../model/TrailNetwork';
import type { CachePort } from '../port/CachePort';
import type { ClockPort } from '../port/ClockPort';
import type { HttpPort } from '../port/HttpPort';
import { InFlightRegistry } from '../util/InFlightRegistry';
import { TRAIL_FETCH_ERROR_MESSAGE } from './TrailFetchError';

const REQUEST_TIMEOUT_MS = 20_000;
const MANIFEST_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TILE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_KEY_PREFIX = 'trail-tiles:v1';
const MANIFEST_CACHE_KEY = `${CACHE_KEY_PREFIX}:manifest`;
const MANIFEST_FILE_NAME = 'manifest.json';

/** 타일 범위 밖 영역을 조회한다 (Overpass 서비스) */
export type TrailNetworkFallback = (bounds: BoundingBox) => Promise<TrailNetwork>;

interface TrailTileServiceOptions {
  http: HttpPort;
  cache: CachePort;
  clock: ClockPort;
  /** `…/trail-tiles/v1/` (끝이 `/`) */
  baseUrl: string;
  fallback: TrailNetworkFallback;
}

const getCenter = (bounds: BoundingBox): GeoPoint => ({
  lng: (bounds.west + bounds.east) / 2,
  lat: (bounds.south + bounds.north) / 2,
});

const containsPoint = (bounds: BoundingBox, point: GeoPoint): boolean =>
  point.lat >= bounds.south &&
  point.lat <= bounds.north &&
  point.lng >= bounds.west &&
  point.lng <= bounds.east;

/** 등산로 점들의 경계 상자가 영역과 겹치는지 (경계 포함) */
const overlapsTrail = (bounds: BoundingBox, trail: Trail): boolean => {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const point of trail.points) {
    minLng = Math.min(minLng, point.lng);
    maxLng = Math.max(maxLng, point.lng);
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
  }

  return maxLng >= bounds.west && minLng <= bounds.east && maxLat >= bounds.south && minLat <= bounds.north;
};

/** 칸들을 합친다: id 중복 제거(먼저 나온 것), 영역과 겹치는 길·영역 안 POI만 */
const mergeTiles = (bounds: BoundingBox, tiles: TrailTileContent[]): TrailTileContent => {
  const trailIds = new Set<string>();
  const poiIds = new Set<string>();
  const trails: Trail[] = [];
  const pois: Poi[] = [];

  for (const tile of tiles) {
    for (const trail of tile.trails) {
      if (!trailIds.has(trail.id) && overlapsTrail(bounds, trail)) {
        trailIds.add(trail.id);
        trails.push(trail);
      }
    }

    for (const poi of tile.pois) {
      if (!poiIds.has(poi.id) && containsPoint(bounds, poi.point)) {
        poiIds.add(poi.id);
        pois.push(poi);
      }
    }
  }

  return { trails, pois };
};

/** 자체 정적 타일(OSM 한국 추출본 + 산림청)에서 국내 등산로·POI를 조회한다 (F17) */
export class TrailTileService {
  private readonly http: HttpPort;

  private readonly cache: CachePort;

  private readonly clock: ClockPort;

  private readonly baseUrl: string;

  private readonly fallback: TrailNetworkFallback;

  /** 같은 영역의 동시 요청은 하나로 합친다 */
  private readonly inFlight = new InFlightRegistry<TrailNetwork>();

  constructor({ http, cache, clock, baseUrl, fallback }: TrailTileServiceOptions) {
    this.http = http;
    this.cache = cache;
    this.clock = clock;
    this.baseUrl = baseUrl;
    this.fallback = fallback;
  }

  /** bounds는 validateBoundingBox로 검증된 영역 */
  fetchTrailNetwork = async (bounds: BoundingBox): Promise<TrailNetwork> => {
    const rounded = roundBounds(bounds);
    const key = `${rounded.south},${rounded.west},${rounded.north},${rounded.east}`;

    return this.inFlight.run(key, async () => this.loadTrailNetwork(rounded));
  };

  private loadTrailNetwork = async (rounded: BoundingBox): Promise<TrailNetwork> => {
    // 범위 밖은 매니페스트를 받지 않는다 — 타일 서버가 죽어도 국외 조회는 된다
    if (!containsPoint(TRAIL_TILE_COVERAGE, getCenter(rounded))) {
      return this.fallback(rounded);
    }

    // 매니페스트 요청 자체가 실패하면 재시도하지 않는다
    const manifest = await this.guardFetch(async () => this.loadManifest());
    const tiles = await this.loadTilesWithRefresh(manifest, rounded);
    const { trails, pois } = mergeTiles(rounded, tiles);

    return {
      bounds: rounded,
      trails,
      pois,
      fetchedAt: new Date(this.clock.now()).toISOString(),
    };
  };

  /**
   * 칸이 오래됐거나(b ≠ 매니페스트 builtAt) 칸 요청·디코딩이 실패하면 재배포로 보고,
   * 매니페스트를 캐시 없이 다시 받아 칸 목록을 다시 정한 뒤 한 번만 다시 받는다
   */
  private loadTilesWithRefresh = async (
    manifest: TrailTileManifest,
    rounded: BoundingBox,
  ): Promise<TrailTileContent[]> => {
    try {
      return await this.loadTiles(manifest, rounded);
    } catch {
      const refreshed = await this.guardFetch(async () => this.fetchManifest());

      return this.guardFetch(async () => this.loadTiles(refreshed, rounded));
    }
  };

  /** 요청 실패·형식 오류는 모두 같은 문구로 던진다 (Overpass로 넘어가지 않는다). 원래 오류는 cause에 남긴다 */
  private guardFetch = async <T>(load: () => Promise<T>): Promise<T> => {
    try {
      return await load();
    } catch (cause) {
      throw new Error(TRAIL_FETCH_ERROR_MESSAGE, { cause });
    }
  };

  /** 영역과 겹치면서 매니페스트에 있는 칸을 모두 받는다. 하나라도 실패하거나 오래된 칸이 있으면 던진다 */
  private loadTiles = async (manifest: TrailTileManifest, rounded: BoundingBox): Promise<TrailTileContent[]> => {
    const available = new Set(manifest.cells);
    const keys = listTrailTileCellKeys(rounded).filter((key) => available.has(key));
    // 모든 요청이 끝난 뒤 판단해, 재시도 중에 이전 요청이 남지 않게 한다
    const results = await Promise.allSettled(keys.map(async (key) => this.loadTile(manifest, key)));
    const tiles: TrailTileContent[] = [];

    for (const result of results) {
      if (result.status === 'rejected') {
        throw result.reason;
      }

      if (result.value.builtAt !== manifest.builtAt) {
        throw new Error('등산로 타일 빌드 시각이 매니페스트와 다름');
      }

      tiles.push(result.value);
    }

    return tiles;
  };

  private loadManifest = async (): Promise<TrailTileManifest> => {
    const cached = await this.cache.read(MANIFEST_CACHE_KEY, MANIFEST_CACHE_MAX_AGE_MS, isTrailTileManifest);

    if (cached) {
      return cached;
    }

    return this.fetchManifest();
  };

  /** 캐시를 건너뛰고 매니페스트를 받아 캐시를 갱신한다 */
  private fetchManifest = async (): Promise<TrailTileManifest> => {
    const json = await this.http.fetchJson(`${this.baseUrl}${MANIFEST_FILE_NAME}`, {
      timeoutMs: REQUEST_TIMEOUT_MS,
    });

    if (!isTrailTileManifest(json)) {
      throw new Error('등산로 타일 매니페스트 형식 오류');
    }

    await this.cache.write(MANIFEST_CACHE_KEY, json, MANIFEST_CACHE_MAX_AGE_MS);

    return json;
  };

  /** 칸 하나를 캐시나 서버에서 받는다. 매니페스트와 빌드 시각이 다른 칸은 캐시에 쓰지 않는다 */
  private loadTile = async (manifest: TrailTileManifest, key: string): Promise<TrailTileData> => {
    const cacheKey = `${CACHE_KEY_PREFIX}:${manifest.builtAt}:${key}`;
    const cached = await this.cache.read(cacheKey, TILE_CACHE_MAX_AGE_MS, isEncodedTrailTileShape);

    if (cached) {
      try {
        const content = decodeTrailTile(cached);

        if (content.builtAt === manifest.builtAt) {
          return content;
        }
      } catch {
        // 손상된 캐시는 무시하고 다시 받는다
      }
    }

    const json = await this.http.fetchJson(`${this.baseUrl}${key}.json`, { timeoutMs: REQUEST_TIMEOUT_MS });
    const content = decodeTrailTile(json);

    if (content.builtAt === manifest.builtAt) {
      await this.cache.write(cacheKey, json, TILE_CACHE_MAX_AGE_MS);
    }

    return content;
  };
}
