import { computeDistance } from '../domain/geo/GeoMath';
import {
  COMMONS_IMAGE_HOSTS,
  COMMONS_PAGE_HOST,
  isAllowedLicenseUrl,
  isHttpsUrlOnHost,
  parseCommonsResponse,
} from '../domain/photo/CommonsParser';
import type { BoundingBox } from '../model/BoundingBox';
import type { GeoPoint } from '../model/GeoPoint';
import type { Photo } from '../model/Photo';
import type { CachePort } from '../port/CachePort';
import type { ClockPort } from '../port/ClockPort';
import type { HttpPort } from '../port/HttpPort';
import { InFlightRegistry } from '../util/InFlightRegistry';
import { isRecord } from '../util/TypeGuard';
import { COMMONS_API_URL } from './DataEndpoints';

const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_ERROR_MESSAGE = '현장 사진을 불러오지 못했습니다.';
/** 최종 반환 사진 수 상한 */
const MAX_PHOTOS = 200;
/** geosearch 한 번에 받을 후보 수 */
const GEOSEARCH_LIMIT = 200;
/** imageinfo(extmetadata)는 응답당 약 50건씩 나뉘어 오므로 continue를 따라간다 */
const MAX_CONTINUE_ROUNDS = 6;
/** 요청 한 번의 타임아웃 (ms) */
const REQUEST_TIMEOUT_MS = 20_000;
/** continue·toobig 대체 검색을 모두 합친 전체 기한 (ms). 넘기면 받은 만큼만 쓴다 */
const OVERALL_DEADLINE_MS = 30_000;
/** 썸네일 가로 (px) */
const THUMBNAIL_WIDTH = 640;
/** geosearch 반경 상한 (m, API 최대값) */
const MAX_SEARCH_RADIUS_METERS = 10_000;
/**
 * bbox 모드 면적 상한 (m²). API는 (반경 상한 × 2)² = 400 km²를 넘는 bbox를 `toobig`으로 거절한다.
 * 위도 보정 오차를 감안해 여유를 둔다.
 */
const MAX_BBOX_AREA_SQUARE_METERS = 380_000_000;
const METERS_PER_DEGREE = 111_320;
const DEG_TO_RAD = Math.PI / 180;
const BBOX_TOO_BIG_CODE = 'toobig';
/** 파일 네임스페이스 */
const FILE_NAMESPACE = '6';
const COORDINATE_PRECISION = 1000;

const BASE_PARAMS: Record<string, string> = {
  action: 'query',
  format: 'json',
  formatversion: '2',
  generator: 'geosearch',
  ggsnamespace: FILE_NAMESPACE,
  ggslimit: String(GEOSEARCH_LIMIT),
  prop: 'imageinfo|coordinates',
  iiprop: 'url|extmetadata|size|mime',
  iiurlwidth: String(THUMBNAIL_WIDTH),
  iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|ImageDescription|DateTimeOriginal',
  coprimary: 'primary',
  colimit: 'max',
  /** 익명 CORS 요청 (웹). 데스크탑(Origin 없음)에서도 그대로 동작한다 */
  origin: '*',
};

/** API가 200 응답 본문에 담아 보내는 오류 */
class CommonsApiError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`Commons API 오류: ${code}`);
    this.name = 'CommonsApiError';
    this.code = code;
  }
}

const roundCoordinate = (value: number): number =>
  Math.round(value * COORDINATE_PRECISION) / COORDINATE_PRECISION;

const roundBounds = (bounds: BoundingBox): BoundingBox => ({
  south: roundCoordinate(bounds.south),
  west: roundCoordinate(bounds.west),
  north: roundCoordinate(bounds.north),
  east: roundCoordinate(bounds.east),
});

const getCenter = (bounds: BoundingBox): GeoPoint => ({
  lng: (bounds.west + bounds.east) / 2,
  lat: (bounds.south + bounds.north) / 2,
});

/** 등장방형 근사 면적 (m²) */
const estimateArea = (bounds: BoundingBox): number => {
  const height = (bounds.north - bounds.south) * METERS_PER_DEGREE;
  const width =
    (bounds.east - bounds.west) * METERS_PER_DEGREE * Math.cos(getCenter(bounds).lat * DEG_TO_RAD);

  return height * width;
};

const isInside = (point: GeoPoint, bounds: BoundingBox): boolean =>
  point.lat >= bounds.south &&
  point.lat <= bounds.north &&
  point.lng >= bounds.west &&
  point.lng <= bounds.east;

/** bbox 모드: `north|west|south|east` */
const buildBoxParams = (bounds: BoundingBox): Record<string, string> => ({
  ggsbbox: `${bounds.north}|${bounds.west}|${bounds.south}|${bounds.east}`,
});

/** 반경 모드: 중심 + 최대 반경 (결과는 나중에 bbox로 거른다) */
const buildRadiusParams = (bounds: BoundingBox): Record<string, string> => {
  const center = getCenter(bounds);

  return { ggscoord: `${center.lat}|${center.lng}`, ggsradius: String(MAX_SEARCH_RADIUS_METERS) };
};

const readApiErrorCode = (json: unknown): string | null =>
  isRecord(json) && isRecord(json.error) ? String(json.error.code ?? 'unknown') : null;

const readContinue = (json: unknown): Record<string, string> | null => {
  if (!isRecord(json) || !isRecord(json.continue)) {
    return null;
  }

  const params: Record<string, string> = {};

  for (const [key, value] of Object.entries(json.continue)) {
    if (typeof value === 'string' || typeof value === 'number') {
      params[key] = String(value);
    }
  }

  return params;
};

/** continue 응답마다 일부 페이지에만 imageinfo가 붙어 오므로 pageid 기준으로 속성을 합친다 */
const mergePages = (merged: Map<number, Record<string, unknown>>, json: unknown): void => {
  const pages =
    isRecord(json) && isRecord(json.query) && Array.isArray(json.query.pages) ? json.query.pages : [];

  for (const page of pages as unknown[]) {
    if (!isRecord(page) || typeof page.pageid !== 'number') {
      continue;
    }

    const existing = merged.get(page.pageid) ?? {};

    for (const [key, value] of Object.entries(page)) {
      if (value !== undefined) {
        existing[key] = value;
      }
    }

    merged.set(page.pageid, existing);
  }
};

/** 캐시에서 읽은 값이 Photo[] 형식인지 확인한다 (URL 호스트도 다시 검사) */
const isPhotoList = (value: unknown): value is Photo[] =>
  Array.isArray(value) &&
  value.every(
    (photo) =>
      isRecord(photo) &&
      typeof photo.id === 'string' &&
      typeof photo.title === 'string' &&
      isRecord(photo.point) &&
      typeof photo.point.lng === 'number' &&
      typeof photo.point.lat === 'number' &&
      isHttpsUrlOnHost(photo.thumbnailUrl, COMMONS_IMAGE_HOSTS) &&
      isHttpsUrlOnHost(photo.pageUrl, [COMMONS_PAGE_HOST]) &&
      typeof photo.width === 'number' &&
      typeof photo.height === 'number' &&
      typeof photo.author === 'string' &&
      typeof photo.license === 'string' &&
      (photo.licenseUrl === undefined || isAllowedLicenseUrl(photo.licenseUrl)) &&
      (photo.description === undefined || typeof photo.description === 'string') &&
      (photo.takenAt === undefined || typeof photo.takenAt === 'string'),
  );

interface PageCollection {
  pages: Record<string, unknown>[];
  /** continue를 끝까지 따라갔는지 (아니면 캐시하지 않는다) */
  isComplete: boolean;
}

/** 기한 초과·이어받기 실패: 받은 페이지가 있으면 미완료로 돌려주고, 없으면 오류 */
const takePartialPages = (merged: Map<number, Record<string, unknown>>): PageCollection => {
  if (merged.size === 0) {
    throw new Error(FETCH_ERROR_MESSAGE);
  }

  return { pages: [...merged.values()], isComplete: false };
};

interface PhotoServiceOptions {
  http: HttpPort;
  cache: CachePort;
  clock: ClockPort;
}

/** Wikimedia Commons에서 영역 내 좌표가 있는 사진을 조회한다 (캐시 7일) */
export class PhotoService {
  private readonly http: HttpPort;

  private readonly cache: CachePort;

  private readonly clock: ClockPort;

  /** 같은 영역의 동시 요청은 하나로 합친다 */
  private readonly inFlight = new InFlightRegistry<Photo[]>();

  constructor({ http, cache, clock }: PhotoServiceOptions) {
    this.http = http;
    this.cache = cache;
    this.clock = clock;
  }

  /** bounds는 validateBoundingBox로 검증된 영역 */
  fetchPhotos = async (bounds: BoundingBox): Promise<Photo[]> => {
    const rounded = roundBounds(bounds);
    const cacheKey = `commons:${rounded.south},${rounded.west},${rounded.north},${rounded.east}`;

    return this.inFlight.run(cacheKey, async () => this.loadPhotos(rounded, cacheKey));
  };

  private loadPhotos = async (rounded: BoundingBox, cacheKey: string): Promise<Photo[]> => {
    const cached = await this.cache.read(cacheKey, CACHE_MAX_AGE_MS, isPhotoList);

    if (cached) {
      return cached;
    }

    let collection: PageCollection;

    try {
      collection = await this.collectPages(rounded);
    } catch {
      throw new Error(FETCH_ERROR_MESSAGE);
    }

    const center = getCenter(rounded);
    const photos = parseCommonsResponse({ query: { pages: collection.pages } })
      .filter((photo) => isInside(photo.point, rounded))
      .map((photo) => ({ photo, distance: computeDistance(center, photo.point) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_PHOTOS)
      .map((entry) => entry.photo);

    if (collection.isComplete) {
      await this.cache.write(cacheKey, photos, CACHE_MAX_AGE_MS);
    }

    return photos;
  };

  /**
   * 면적이 API 한도 안이면 bbox, 아니면(또는 toobig이면) 중심 반경 검색. 모든 라운드가 하나의 기한을 공유한다.
   * 반경 모드에서는 10 km 원 밖이지만 bbox 모서리 안에 있는 사진은 의도적으로 반환하지 않는다.
   */
  private collectPages = async (bounds: BoundingBox): Promise<PageCollection> => {
    const deadlineMs = this.clock.now() + OVERALL_DEADLINE_MS;

    if (estimateArea(bounds) > MAX_BBOX_AREA_SQUARE_METERS) {
      return this.requestAllPages(buildRadiusParams(bounds), deadlineMs);
    }

    try {
      return await this.requestAllPages(buildBoxParams(bounds), deadlineMs);
    } catch (error) {
      if (error instanceof CommonsApiError && error.code === BBOX_TOO_BIG_CODE) {
        return this.requestAllPages(buildRadiusParams(bounds), deadlineMs);
      }

      throw error;
    }
  };

  /**
   * 첫 응답 실패는 오류, 이후 continue 실패는 받은 만큼만 쓴다.
   * 기한(deadlineMs)이 지나면 멈추고 받은 만큼만 돌려준다 (받은 것이 없으면 오류, 부분 결과는 캐시하지 않는다).
   */
  private requestAllPages = async (
    searchParams: Record<string, string>,
    deadlineMs: number,
  ): Promise<PageCollection> => {
    const merged = new Map<number, Record<string, unknown>>();
    let continueParams: Record<string, string> = {};

    for (let round = 0; round < MAX_CONTINUE_ROUNDS; round += 1) {
      const remainingMs = deadlineMs - this.clock.now();

      if (remainingMs <= 0) {
        return takePartialPages(merged);
      }

      const query = new URLSearchParams({ ...BASE_PARAMS, ...searchParams, ...continueParams });
      let json: unknown;

      try {
        json = await this.http.fetchJson(`${COMMONS_API_URL}?${query.toString()}`, {
          timeoutMs: Math.min(REQUEST_TIMEOUT_MS, remainingMs),
        });
      } catch (error) {
        if (round === 0) {
          throw error;
        }

        return takePartialPages(merged);
      }

      const errorCode = readApiErrorCode(json);

      if (errorCode) {
        if (round === 0) {
          throw new CommonsApiError(errorCode);
        }

        return takePartialPages(merged);
      }

      mergePages(merged, json);

      const next = readContinue(json);

      if (!next) {
        return { pages: [...merged.values()], isComplete: true };
      }

      continueParams = next;
    }

    return { pages: [...merged.values()], isComplete: false };
  };
}
