import { computePathLength } from '../domain/geo/GeoMath';
import type { BoundingBox } from '../model/BoundingBox';
import type { ElevatedPoint, GeoPoint } from '../model/GeoPoint';
import type { Mountain } from '../model/Mountain';
import { PLAN_MEMO_MAX_LENGTH, PLAN_NAME_MAX_LENGTH } from '../model/PlanLimits';
import type { RoutePlan } from '../model/RoutePlan';
import { normalizeTimetableSettings } from '../domain/route/TimetableSettingsRules';
import { isRecord } from '../util/TypeGuard';

/** 한 변의 최대 크기 (도). 과도한 Overpass 요청을 막는다 */
export const MAX_BOUNDS_SPAN_DEGREES = 0.5;
/** 검색어 길이 상한 (GeocodeService도 같은 값으로 자른다) */
const MAX_QUERY_LENGTH = 100;
const MAX_URL_LENGTH = 2048;
const MAX_ID_LENGTH = 64;
const MAX_NAME_LENGTH = PLAN_NAME_MAX_LENGTH;
const MAX_MEMO_LENGTH = PLAN_MEMO_MAX_LENGTH;
const MAX_DATE_LENGTH = 64;
const MAX_WAYPOINTS = 1_000;
const MAX_PATH_POINTS = 200_000;
/** 건물 조회 경로 최대 점 수 (프로파일 20 m 간격 기준 약 400 km). 데이터 서비스가 단순화한 뒤 질의한다 */
const MAX_BUILDING_PATH_POINTS = 20_000;
const MIN_BUILDING_PATH_POINTS = 2;

/** 건물 조회 경로 총길이 상한 (m). 넘으면 버퍼 질의가 과도해진다 */
export const MAX_BUILDING_PATH_LENGTH_METERS = 300_000;
const MIN_ELEVATION = -500;
const MAX_ELEVATION = 9_000;
const INVALID_INPUT_MESSAGE = '요청 값이 올바르지 않습니다.';

const fail = (message: string = INVALID_INPUT_MESSAGE): never => {
  throw new Error(message);
};

const readFinite = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail();
  }

  return value;
};

const readString = (value: unknown, maxLength: number): string => {
  if (typeof value !== 'string' || value.length > maxLength) {
    return fail();
  }

  return value;
};

const readDate = (value: unknown): string => {
  const text = readString(value, MAX_DATE_LENGTH);

  if (Number.isNaN(Date.parse(text))) {
    return fail();
  }

  return text;
};

const readArray = (value: unknown, maxLength: number): unknown[] => {
  if (!Array.isArray(value) || value.length > maxLength) {
    return fail();
  }

  return value;
};

const readLatitude = (value: unknown): number => {
  const lat = readFinite(value);

  if (lat < -90 || lat > 90) {
    return fail();
  }

  return lat;
};

const readLongitude = (value: unknown): number => {
  const lng = readFinite(value);

  if (lng < -180 || lng > 180) {
    return fail();
  }

  return lng;
};

const readElevation = (value: unknown): number => {
  const elevation = readFinite(value);

  if (elevation < MIN_ELEVATION || elevation > MAX_ELEVATION) {
    return fail();
  }

  return elevation;
};

export const validateGeoPoint = (value: unknown): GeoPoint => {
  if (!isRecord(value)) {
    return fail();
  }

  return { lng: readLongitude(value.lng), lat: readLatitude(value.lat) };
};

const validateElevatedPoint = (value: unknown): ElevatedPoint => {
  if (!isRecord(value)) {
    return fail();
  }

  return { ...validateGeoPoint(value), elevation: readElevation(value.elevation) };
};

export const validateOptionalElevation = (value: unknown): number | undefined =>
  value === undefined || value === null ? undefined : readElevation(value);

/** south<north, west<east, 한 변 0.5° 이하 */
export const validateBoundingBox = (value: unknown): BoundingBox => {
  if (!isRecord(value)) {
    return fail();
  }

  const bounds: BoundingBox = {
    south: readLatitude(value.south),
    west: readLongitude(value.west),
    north: readLatitude(value.north),
    east: readLongitude(value.east),
  };

  if (bounds.south >= bounds.north || bounds.west >= bounds.east) {
    return fail('조회 영역이 올바르지 않습니다.');
  }

  if (
    bounds.north - bounds.south > MAX_BOUNDS_SPAN_DEGREES ||
    bounds.east - bounds.west > MAX_BOUNDS_SPAN_DEGREES
  ) {
    return fail('조회 영역이 너무 넓습니다. 지도를 더 확대해 주세요.');
  }

  return bounds;
};

/** 건물 조회 경로: 배열, 2–20,000점, 각 좌표 유한·범위 안, 총길이 300 km 이하. 알려진 필드(lng, lat)만 복사한다 */
export const validateBuildingPath = (value: unknown): GeoPoint[] => {
  const points = readArray(value, MAX_BUILDING_PATH_POINTS);

  if (points.length < MIN_BUILDING_PATH_POINTS) {
    return fail('건물 조회 경로가 올바르지 않습니다.');
  }

  const path = points.map(validateGeoPoint);

  if (computePathLength(path) > MAX_BUILDING_PATH_LENGTH_METERS) {
    return fail('건물 조회 경로가 너무 깁니다. (최대 300 km)');
  }

  return path;
};

/** 검색어는 길이 상한으로 잘라서 받는다 */
export const validateQuery = (value: unknown): string => {
  if (typeof value !== 'string') {
    return fail();
  }

  return value.slice(0, MAX_QUERY_LENGTH);
};

export const validatePlanId = (value: unknown): string => readString(value, MAX_ID_LENGTH);

/**
 * https 링크만 허용한다 (데스크탑 shell.openExternal·창 이동, 웹 새 탭 공용).
 * `https://accounts.google.com@evil.example/`처럼 사용자 정보로 호스트를 위장한 URL은 거부한다.
 */
export const validateHttpsUrl = (value: unknown): string => {
  const text = readString(value, MAX_URL_LENGTH);
  let url: URL;

  try {
    url = new URL(text);
  } catch {
    return fail('열 수 없는 링크입니다.');
  }

  if (url.protocol !== 'https:') {
    return fail('https 링크만 열 수 있습니다.');
  }

  if (url.username !== '' || url.password !== '') {
    return fail('사용자 정보가 포함된 링크는 열 수 없습니다.');
  }

  return url.toString();
};

const validateMountain = (value: unknown): Mountain => {
  if (!isRecord(value)) {
    return fail();
  }

  const mountain: Mountain = {
    id: readString(value.id, MAX_ID_LENGTH),
    name: readString(value.name, MAX_NAME_LENGTH),
    elevation: readElevation(value.elevation),
    region: readString(value.region, MAX_NAME_LENGTH),
    summit: validateGeoPoint(value.summit),
  };

  if (value.nameEn !== undefined) {
    mountain.nameEn = readString(value.nameEn, MAX_NAME_LENGTH);
  }

  return mountain;
};

/** renderer가 보낸 계획을 검증하고 알려진 필드만 복사한다 (id 형식은 PlanLibraryService가 검사) */
export const validateRoutePlan = (value: unknown): RoutePlan => {
  if (!isRecord(value)) {
    return fail();
  }

  const plan: RoutePlan = {
    id: validatePlanId(value.id),
    name: readString(value.name, MAX_NAME_LENGTH),
    mountain: validateMountain(value.mountain),
    waypoints: readArray(value.waypoints, MAX_WAYPOINTS).map(validateGeoPoint),
    path: readArray(value.path, MAX_PATH_POINTS).map(validateElevatedPoint),
    departure: readDate(value.departure),
    memo: readString(value.memo, MAX_MEMO_LENGTH),
    createdAt: readDate(value.createdAt),
    updatedAt: readDate(value.updatedAt),
  };

  // 시간표 설정은 선택 필드 (F27): 깨진 값도 계획 전체를 거부하지 않고 기본값으로 바꾼다
  if (value.timetable !== undefined) {
    plan.timetable = normalizeTimetableSettings(value.timetable, plan.waypoints.length);
  }

  return plan;
};
