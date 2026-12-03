import type { GeoPoint } from '../../model/GeoPoint';
import { simplifyPathToLimit } from '../geo/PathSimplifier';

interface BuildingQueryOptions {
  /** 경로 양쪽 버퍼 반경 (m) */
  radiusMeters: number;
  /** 응답 최대 건물 수 */
  maxCount: number;
  /** Overpass 서버 측 실행 제한 (초) */
  timeoutSeconds: number;
}

/** 건물 질의 전 경로 단순화 허용 오차 (m). 버퍼 300 m에 비해 충분히 작다 */
export const BUILDING_PATH_TOLERANCE_METERS = 15;
/** 질의 문자열에 넣는 최대 점 수 (넘으면 허용 오차를 키운다) */
export const MAX_BUILDING_QUERY_POINTS = 400;
/** 좌표 소수 자릿수 (1e-5° ≈ 1 m) */
const COORDINATE_DECIMALS = 5;
const COORDINATE_SCALE = 10 ** COORDINATE_DECIMALS;
const MIN_PATH_POINTS = 2;

const roundCoordinate = (value: number): number => Math.round(value * COORDINATE_SCALE) / COORDINATE_SCALE;

const formatCoordinate = (value: number): string => {
  if (!Number.isFinite(value)) {
    throw new Error('건물 조회 경로 좌표가 올바르지 않습니다.');
  }

  return value.toFixed(COORDINATE_DECIMALS);
};

/**
 * 건물 질의·캐시 키용 경로: 단순화(허용 오차 15 m, 최대 400점) 후 좌표를 소수 다섯째 자리로 반올림하고
 * 반올림으로 같아진 연속 점은 하나로 합친다.
 */
export const prepareBuildingPath = (path: GeoPoint[]): GeoPoint[] => {
  const simplified = simplifyPathToLimit(path, BUILDING_PATH_TOLERANCE_METERS, MAX_BUILDING_QUERY_POINTS);
  const prepared: GeoPoint[] = [];

  for (const point of simplified) {
    const rounded = { lng: roundCoordinate(point.lng), lat: roundCoordinate(point.lat) };
    const previous = prepared.at(-1);

    if (previous && previous.lng === rounded.lng && previous.lat === rounded.lat) {
      continue;
    }

    prepared.push(rounded);
  }

  return prepared;
};

/** 경로 좌표를 `lat,lng,lat,lng,…`(고정 소수 자릿수)로 쓴다. 유한하지 않은 좌표면 던진다 */
const formatPathCoordinates = (path: GeoPoint[]): string =>
  path.map((point) => `${formatCoordinate(point.lat)},${formatCoordinate(point.lng)}`).join(',');

/** 캐시 키·동시 요청 합치기용 경로 문자열 (BuildingService가 해시한다) */
export const formatBuildingPathKey = (path: GeoPoint[]): string => formatPathCoordinates(path);

/**
 * 경로 폴리라인 버퍼(`around:반경,lat1,lng1,…`) 안의 건물 질의(`building=no` 제외). 숫자는 모두 검사·고정 자릿수로 넣는다.
 * qt 정렬 + 개수 상한이라 상한을 넘으면 일부가 빠지지만, 질의 영역 자체가 경로 주변이므로 등산로와 무관한 건물이 상한을 채우지 않는다.
 */
export const buildBuildingQuery = (path: GeoPoint[], options: BuildingQueryOptions): string => {
  if (path.length < MIN_PATH_POINTS) {
    throw new Error('건물 조회 경로는 두 점 이상이어야 합니다.');
  }

  const radius = Math.round(options.radiusMeters);
  const maxCount = Math.floor(options.maxCount);
  const timeout = Math.round(options.timeoutSeconds);

  if (![radius, maxCount, timeout].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('건물 조회 설정이 올바르지 않습니다.');
  }

  return [
    `[out:json][timeout:${timeout}];`,
    `way["building"]["building"!="no"](around:${radius},${formatPathCoordinates(path)});`,
    `out geom qt ${maxCount};`,
  ].join('\n');
};
