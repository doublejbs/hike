import { isRecord } from '../../util/TypeGuard';

/** 동서트레일 JSON 형식 버전 */
export const EAST_WEST_TRAIL_VERSION = 1;

/** 구간을 경로로 열 때 쓰는 임시 산 id 접두사 */
export const EAST_WEST_TRAIL_MOUNTAIN_ID_PREFIX = 'ewt-';

const MIN_SECTION_NUMBER = 1;
const MAX_SECTION_NUMBER = 99;
const MIN_VIA_COUNT = 2;
const MIN_REGION_COUNT = 1;
const MIN_PATH_POINTS = 2;
const MAX_LONGITUDE = 180;
const MAX_LATITUDE = 90;

/** 동서트레일 한 구간 (F19) */
export interface EastWestTrailSection {
  /** 구간 번호 (1–99) */
  number: number;
  /** 거쳐 가는 지점 (첫 항목 = 시작, 마지막 = 끝) */
  via: string[];
  /** 코스정보 PDF의 공식 거리 (km) */
  officialKm: number;
  /** 시·군·구 */
  regions: string[];
  /** GPX에서 잰 거리 (km, 소수 1자리) */
  lengthKm: number;
  /** 구간 선 [lng, lat][] (서쪽 → 동쪽) */
  path: Array<[number, number]>;
}

/** 개발용 스크립트가 만들어 앱에 묶는 동서트레일 데이터 (F19) */
export interface EastWestTrailData {
  version: typeof EAST_WEST_TRAIL_VERSION;
  /** 만든 시각 (ISO 8601) */
  builtAt: string;
  /** 노선도 기준일 (YYYY-MM-DD) */
  referenceDate: string;
  /** 번호 순 */
  sections: EastWestTrailSection[];
}

const isPositiveFinite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isStringList = (value: unknown, minCount: number): value is string[] =>
  Array.isArray(value) &&
  value.length >= minCount &&
  value.every((item: unknown) => typeof item === 'string');

const isPathPoint = (value: unknown): value is [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) {
    return false;
  }

  const [lng, lat] = value as unknown[];

  return (
    typeof lng === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    Math.abs(lng) <= MAX_LONGITUDE &&
    Math.abs(lat) <= MAX_LATITUDE
  );
};

const isSection = (value: unknown): value is EastWestTrailSection => {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.number === 'number' &&
    Number.isInteger(value.number) &&
    value.number >= MIN_SECTION_NUMBER &&
    value.number <= MAX_SECTION_NUMBER &&
    isStringList(value.via, MIN_VIA_COUNT) &&
    isPositiveFinite(value.officialKm) &&
    isStringList(value.regions, MIN_REGION_COUNT) &&
    isPositiveFinite(value.lengthKm) &&
    Array.isArray(value.path) &&
    value.path.length >= MIN_PATH_POINTS &&
    value.path.every(isPathPoint)
  );
};

/**
 * 동서트레일 JSON 형식 검사: 버전 1, 문자열 builtAt·referenceDate, 구간 1개 이상
 * (번호 1–99 정수·중복 없음, via 2개 이상, officialKm·lengthKm 0 초과 유한수, regions 1개 이상, path 점 2개 이상·경위도 범위)
 */
export const isEastWestTrailData = (value: unknown): value is EastWestTrailData => {
  if (!isRecord(value)) {
    return false;
  }

  if (
    value.version !== EAST_WEST_TRAIL_VERSION ||
    typeof value.builtAt !== 'string' ||
    typeof value.referenceDate !== 'string' ||
    !Array.isArray(value.sections) ||
    value.sections.length === 0 ||
    !value.sections.every(isSection)
  ) {
    return false;
  }

  const numbers = new Set(value.sections.map((section: EastWestTrailSection) => section.number));

  return numbers.size === value.sections.length;
};

/** `동서트레일 N구간` */
export const formatEastWestTrailTitle = (section: EastWestTrailSection): string =>
  `동서트레일 ${section.number}구간`;

/** `<첫 지점> → <끝 지점>` */
export const formatEastWestTrailRoute = (section: EastWestTrailSection): string =>
  `${section.via[0] ?? ''} → ${section.via.at(-1) ?? ''}`;

/** 구간을 열 때 쓰는 임시 산 id (`ewt-<번호>`) */
export const toEastWestTrailMountainId = (sectionNumber: number): string =>
  `${EAST_WEST_TRAIL_MOUNTAIN_ID_PREFIX}${sectionNumber}`;
