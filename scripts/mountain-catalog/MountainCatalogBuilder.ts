import { computeDistance, EARTH_RADIUS_METERS } from '../../src/shared/domain/geo/GeoMath';
import type { MountainCatalog } from '../../src/shared/domain/mountain/MountainCatalog';
import { MOUNTAIN_CATALOG_VERSION } from '../../src/shared/domain/mountain/MountainCatalog';
import { KFS_REFERENCE_DATE } from '../../src/shared/domain/trailtile/TrailTileManifest';
import { roundTrailTileCoordinate } from '../../src/shared/domain/trailtile/TrailTileFormat';
import type { BoundingBox } from '../../src/shared/model/BoundingBox';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import type { Mountain } from '../../src/shared/model/Mountain';
import type { Poi } from '../../src/shared/model/Poi';
import type { KfsData, KfsSpot } from '../trail-tiles/KfsReader';
import { SummitSource } from './SummitSource';

const MOUNTAIN_ID_PREFIX = 'kfs-';
const REGION_CODE_LENGTH = 2;
const SUMMIT_KEYWORD = '정상';

/** 봉우리를 찾는 범위: 등산로 경계 상자를 사방으로 넓히는 거리 (m) */
const PEAK_SEARCH_MARGIN_METERS = 3000;
/** 큐레이션 산과 같은 산으로 보는 정상 거리 (m) */
const CURATED_DUPLICATE_METERS = 10_000;
/** 산림청 산끼리 같은 산으로 보는 정상 거리 (m) */
const KFS_DUPLICATE_METERS = 1000;

const METERS_PER_DEGREE = (EARTH_RADIUS_METERS * Math.PI) / 180;
const DEG_TO_RAD = Math.PI / 180;

/** 시·도 코드 → 지역 이름 */
const REGION_BY_CODE: ReadonlyMap<string, string> = new Map([
  ['11', '서울'],
  ['26', '부산'],
  ['27', '대구'],
  ['28', '인천'],
  ['29', '광주'],
  ['30', '대전'],
  ['31', '울산'],
  ['36', '세종'],
  ['41', '경기'],
  ['42', '강원'],
  ['43', '충북'],
  ['44', '충남'],
  ['45', '전북'],
  ['46', '전남'],
  ['47', '경북'],
  ['48', '경남'],
  ['49', '제주'],
  ['50', '제주'],
  ['51', '강원'],
  ['52', '전북'],
]);

const WHITESPACE_PATTERN = /\s+/g;
/** 괄호와 그 안 내용 (반각·전각) */
const PARENTHESES_PATTERN = /[(（][^()（）]*[)）]/g;

/** 여러 지점의 DEM 고도(m) — 입력 순서 그대로 */
export type SampleElevations = (points: GeoPoint[]) => Promise<number[]>;

export interface MountainCatalogStats {
  /** 산림청 자료에서 읽은 산 코드 수 */
  kfsMountains: number;
  droppedWithoutName: number;
  droppedWithoutTrail: number;
  /** 정상 위치·고도를 정하지 못한 산 (DEM 값이 모두 유효하지 않음) */
  droppedWithoutSummit: number;
  droppedUnknownRegion: number;
  /** 큐레이션 산과 겹쳐 뺀 수 */
  droppedCuratedDuplicate: number;
  /** 산림청 산끼리 겹쳐 뺀 수 */
  droppedKfsDuplicate: number;
  /** 최종 산 수 */
  mountains: number;
  /** 최종 산의 정상 결정 방식별 수 */
  summitBySource: Record<SummitSource, number>;
}

export interface MountainCatalogResult {
  catalog: MountainCatalog;
  stats: MountainCatalogStats;
}

interface BuildMountainCatalogInput {
  kfs: KfsData;
  /** 등산로 타일의 봉우리 POI */
  peaks: Poi[];
  curated: Mountain[];
  builtAt: string;
  sampleElevations: SampleElevations;
}

/** 산 코드 하나에 모은 산림청 자료 */
interface KfsMountainSource {
  code: string;
  name?: string;
  trailPoints: GeoPoint[];
  summitSpots: GeoPoint[];
}

interface ResolvedMountain {
  code: string;
  name: string;
  normalizedName: string;
  region: string;
  summit: GeoPoint;
  elevation: number;
  source: SummitSource;
}

interface SummitResult {
  summit: GeoPoint;
  elevation: number;
  source: SummitSource;
}

/** 산 코드 앞 두 자리(시·도 코드)로 지역을 정한다. 표에 없으면 null */
export const resolveRegion = (code: string): string | null =>
  code.length < REGION_CODE_LENGTH ? null : (REGION_BY_CODE.get(code.slice(0, REGION_CODE_LENGTH)) ?? null);

/** 이름 비교용: 괄호(내용 포함)와 공백을 지운다 */
export const normalizeMountainName = (name: string): string =>
  name.replace(PARENTHESES_PATTERN, '').replace(WHITESPACE_PATTERN, '');

/** MANAGE_SP2 또는 DETAIL_SPO 항목에 `정상`이 있는 지점 */
const checkSummitSpot = (spot: KfsSpot): boolean =>
  (spot.category?.includes(SUMMIT_KEYWORD) ?? false) ||
  spot.details.some((detail) => detail.includes(SUMMIT_KEYWORD));

/** 산 코드 비교: 숫자 코드는 크기 순 (자릿수가 적으면 작다), 같은 자릿수는 문자열 순 */
const compareMountainCode = (a: string, b: string): number => {
  if (a.length !== b.length) {
    return a.length - b.length;
  }

  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
};

const groupKfsMountains = (kfs: KfsData): KfsMountainSource[] => {
  const sources = new Map<string, KfsMountainSource>();

  const findSource = (code: string): KfsMountainSource => {
    const existing = sources.get(code);

    if (existing) {
      return existing;
    }

    const created: KfsMountainSource = { code, trailPoints: [], summitSpots: [] };

    sources.set(code, created);

    return created;
  };

  for (const segment of kfs.segments) {
    const source = findSource(segment.mountainCode);

    source.name ??= segment.mountainName;
    segment.paths.forEach((path) => source.trailPoints.push(...path));
  }

  for (const spot of kfs.spots) {
    const source = findSource(spot.mountainCode);

    source.name ??= spot.mountainName;

    if (checkSummitSpot(spot)) {
      source.summitSpots.push(spot.point);
    }
  }

  return [...sources.values()];
};

const computeBounds = (points: GeoPoint[]): BoundingBox => {
  const bounds: BoundingBox = { south: Infinity, west: Infinity, north: -Infinity, east: -Infinity };

  for (const { lng, lat } of points) {
    bounds.south = Math.min(bounds.south, lat);
    bounds.north = Math.max(bounds.north, lat);
    bounds.west = Math.min(bounds.west, lng);
    bounds.east = Math.max(bounds.east, lng);
  }

  return bounds;
};

/** 경계 상자를 사방으로 meters만큼 넓힌다 (경도 폭은 적도에서 먼 쪽 위도 기준이라 조금 넉넉하다) */
const expandBounds = (bounds: BoundingBox, meters: number): BoundingBox => {
  const latDelta = meters / METERS_PER_DEGREE;
  const farLat = Math.max(Math.abs(bounds.south), Math.abs(bounds.north));
  const lngDelta = meters / (METERS_PER_DEGREE * Math.cos(farLat * DEG_TO_RAD));

  return {
    south: bounds.south - latDelta,
    north: bounds.north + latDelta,
    west: bounds.west - lngDelta,
    east: bounds.east + lngDelta,
  };
};

const checkInBounds = ({ lng, lat }: GeoPoint, bounds: BoundingBox): boolean =>
  lat >= bounds.south && lat <= bounds.north && lng >= bounds.west && lng <= bounds.east;

/** 정규화한 봉우리 이름 → 봉우리 */
const indexPeaksByName = (peaks: Poi[]): Map<string, Poi[]> => {
  const index = new Map<string, Poi[]>();
  const seen = new Set<string>();

  for (const peak of peaks) {
    if (peak.name === undefined || seen.has(peak.id)) {
      continue;
    }

    seen.add(peak.id);

    const key = normalizeMountainName(peak.name);
    const list = index.get(key);

    if (list) {
      list.push(peak);
    } else {
      index.set(key, [peak]);
    }
  }

  return index;
};

/**
 * 이름이 산 이름 또는 `<산 이름> 정상`인 봉우리 중 넓힌 등산로 범위 안의 것.
 * 고도가 있는 것이 있으면 가장 높은 것, 모두 없으면 경계 상자 중심에 가장 가까운 것 (같으면 중심 거리 → id 순)
 */
const findSummitPeak = (
  normalizedName: string,
  trailPoints: GeoPoint[],
  peakIndex: Map<string, Poi[]>,
): Poi | null => {
  const bounds = computeBounds(trailPoints);
  const searchBounds = expandBounds(bounds, PEAK_SEARCH_MARGIN_METERS);
  const center: GeoPoint = { lng: (bounds.west + bounds.east) / 2, lat: (bounds.south + bounds.north) / 2 };
  const candidates = [
    ...(peakIndex.get(normalizedName) ?? []),
    ...(peakIndex.get(`${normalizedName}${SUMMIT_KEYWORD}`) ?? []),
  ].filter((peak) => checkInBounds(peak.point, searchBounds));

  if (candidates.length === 0) {
    return null;
  }

  const withElevation = candidates.filter((peak) => peak.elevation !== undefined);
  const pool = withElevation.length > 0 ? withElevation : candidates;
  const ranked = pool
    .map((peak) => ({ peak, distance: computeDistance(peak.point, center) }))
    .sort(
      (a, b) =>
        (b.peak.elevation ?? 0) - (a.peak.elevation ?? 0) ||
        a.distance - b.distance ||
        (a.peak.id < b.peak.id ? -1 : a.peak.id > b.peak.id ? 1 : 0),
    );

  return ranked[0]?.peak ?? null;
};

/** DEM 고도가 가장 높은 점 (같으면 앞의 것) */
const findHighestPoint = async (
  points: GeoPoint[],
  sampleElevations: SampleElevations,
): Promise<{ point: GeoPoint; elevation: number } | null> => {
  const elevations = await sampleElevations(points);
  let best: { point: GeoPoint; elevation: number } | null = null;

  for (const [index, point] of points.entries()) {
    const elevation = elevations[index];

    if (
      elevation !== undefined &&
      Number.isFinite(elevation) &&
      (best === null || elevation > best.elevation)
    ) {
      best = { point, elevation };
    }
  }

  return best;
};

/** 정상 위치·고도: OSM 봉우리 → 산림청 정상 지점(DEM 최고) → 등산로 점(DEM 최고) */
const resolveSummit = async (
  source: KfsMountainSource,
  normalizedName: string,
  peakIndex: Map<string, Poi[]>,
  sampleElevations: SampleElevations,
): Promise<SummitResult | null> => {
  const peak = findSummitPeak(normalizedName, source.trailPoints, peakIndex);

  if (peak) {
    const elevation = peak.elevation ?? (await sampleElevations([peak.point]))[0];

    return elevation === undefined ? null : { summit: peak.point, elevation, source: SummitSource.OSM_PEAK };
  }

  if (source.summitSpots.length > 0) {
    const highestSpot = await findHighestPoint(source.summitSpots, sampleElevations);

    if (highestSpot) {
      return { summit: highestSpot.point, elevation: highestSpot.elevation, source: SummitSource.KFS_SPOT };
    }
  }

  const highestVertex = await findHighestPoint(source.trailPoints, sampleElevations);

  return highestVertex
    ? { summit: highestVertex.point, elevation: highestVertex.elevation, source: SummitSource.HIGHEST_VERTEX }
    : null;
};

const groupByName = <T extends { normalizedName: string }>(items: T[]): Map<string, T[]> => {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const list = groups.get(item.normalizedName);

    if (list) {
      list.push(item);
    } else {
      groups.set(item.normalizedName, [item]);
    }
  }

  return groups;
};

const roundSummit = ({ lat, lng }: GeoPoint): GeoPoint => ({
  lat: roundTrailTileCoordinate(lat),
  lng: roundTrailTileCoordinate(lng),
});

const toMountain = (mountain: ResolvedMountain): Mountain => ({
  id: `${MOUNTAIN_ID_PREFIX}${mountain.code}`,
  name: mountain.name,
  elevation: Math.round(mountain.elevation),
  region: mountain.region,
  summit: roundSummit(mountain.summit),
});

const createEmptySummitCounts = (): Record<SummitSource, number> => ({
  [SummitSource.OSM_PEAK]: 0,
  [SummitSource.KFS_SPOT]: 0,
  [SummitSource.HIGHEST_VERTEX]: 0,
});

/**
 * 산림청 산 목록을 만든다 (F18). 산 읽기 → 지역 → 정상 위치·고도 → 큐레이션과 겹침 정리 → 산림청끼리 겹침 정리 → 산 코드 순.
 * DEM은 sampleElevations로 받아 네트워크 없이 시험할 수 있다
 */
export const buildMountainCatalog = async ({
  kfs,
  peaks,
  curated,
  builtAt,
  sampleElevations,
}: BuildMountainCatalogInput): Promise<MountainCatalogResult> => {
  const sources = groupKfsMountains(kfs).sort((a, b) => compareMountainCode(a.code, b.code));
  const peakIndex = indexPeaksByName(peaks);
  const stats: MountainCatalogStats = {
    kfsMountains: sources.length,
    droppedWithoutName: 0,
    droppedWithoutTrail: 0,
    droppedWithoutSummit: 0,
    droppedUnknownRegion: 0,
    droppedCuratedDuplicate: 0,
    droppedKfsDuplicate: 0,
    mountains: 0,
    summitBySource: createEmptySummitCounts(),
  };
  const resolved: ResolvedMountain[] = [];

  for (const source of sources) {
    const name = source.name;

    if (name === undefined) {
      stats.droppedWithoutName += 1;
      continue;
    }

    if (source.trailPoints.length === 0) {
      stats.droppedWithoutTrail += 1;
      continue;
    }

    const region = resolveRegion(source.code);

    if (region === null) {
      stats.droppedUnknownRegion += 1;
      continue;
    }

    const normalizedName = normalizeMountainName(name);
    const summit = await resolveSummit(source, normalizedName, peakIndex, sampleElevations);

    if (!summit) {
      stats.droppedWithoutSummit += 1;
      continue;
    }

    resolved.push({ code: source.code, name, normalizedName, region, ...summit });
  }

  const curatedByName = groupByName(
    curated.map((mountain) => ({
      normalizedName: normalizeMountainName(mountain.name),
      summit: mountain.summit,
    })),
  );
  const notCurated = resolved.filter((mountain) => {
    const sameName = curatedByName.get(mountain.normalizedName) ?? [];
    const duplicate = sameName.some(
      (item) => computeDistance(item.summit, mountain.summit) <= CURATED_DUPLICATE_METERS,
    );

    if (duplicate) {
      stats.droppedCuratedDuplicate += 1;
    }

    return !duplicate;
  });

  // 산 코드 순으로 훑으며 이미 남긴 같은 이름 산과 1 km 안이면 뺀다 → 코드가 작은 것이 남는다
  const kept: ResolvedMountain[] = [];
  const keptByName = new Map<string, ResolvedMountain[]>();

  for (const mountain of notCurated) {
    const sameName = keptByName.get(mountain.normalizedName) ?? [];

    if (sameName.some((item) => computeDistance(item.summit, mountain.summit) <= KFS_DUPLICATE_METERS)) {
      stats.droppedKfsDuplicate += 1;
      continue;
    }

    sameName.push(mountain);
    keptByName.set(mountain.normalizedName, sameName);
    kept.push(mountain);
  }

  kept.forEach((mountain) => {
    stats.summitBySource[mountain.source] += 1;
  });
  stats.mountains = kept.length;

  return {
    catalog: {
      version: MOUNTAIN_CATALOG_VERSION,
      builtAt,
      kfsReferenceDate: KFS_REFERENCE_DATE,
      mountains: kept.map(toMountain),
    },
    stats,
  };
};

/** 산 하나를 한 줄로 쓴 JSON (diff를 읽기 쉽게). 끝에 줄바꿈 */
export const formatMountainCatalogJson = ({ mountains, ...header }: MountainCatalog): string => {
  const head = JSON.stringify(header).slice(0, -1);
  const body = mountains.map((mountain) => JSON.stringify(mountain)).join(',\n');

  return mountains.length === 0 ? `${head},"mountains":[]}\n` : `${head},"mountains":[\n${body}\n]}\n`;
};
