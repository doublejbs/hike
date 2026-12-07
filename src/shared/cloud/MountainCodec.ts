import { EAST_WEST_TRAIL_MOUNTAIN_ID_PREFIX } from '../domain/eastwesttrail/EastWestTrail';
import type { GeoPoint } from '../model/GeoPoint';
import type { Mountain } from '../model/Mountain';
import { isRecord } from '../util/TypeGuard';

/** GPX에서 만든 임시 산 id 접두사 */
export const GPX_MOUNTAIN_ID_PREFIX = 'gpx-';

/** 임시 산 id 접두사 목록 — GPX 가져오기(F7)·동서트레일 구간(F19). 즐겨찾기·최근 기록 대상 아님 */
const TRANSIENT_MOUNTAIN_ID_PREFIXES: readonly string[] = [
  GPX_MOUNTAIN_ID_PREFIX,
  EAST_WEST_TRAIL_MOUNTAIN_ID_PREFIX,
];

const MAX_TEXT_LENGTH = 200;
const MIN_ELEVATION = -500;
const MAX_ELEVATION = 9_000;

const isTextInRange = (value: unknown, minLength: number): value is string =>
  typeof value === 'string' && value.length >= minLength && value.length <= MAX_TEXT_LENGTH;

const isFiniteInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const decodeSummit = (raw: unknown): GeoPoint | null => {
  if (!isRecord(raw) || !isFiniteInRange(raw.lng, -180, 180) || !isFiniteInRange(raw.lat, -90, 90)) {
    return null;
  }

  return { lng: raw.lng, lat: raw.lat };
};

export const isTransientMountainId = (id: string): boolean =>
  TRANSIENT_MOUNTAIN_ID_PREFIXES.some((prefix) => id.startsWith(prefix));

/**
 * 서버에서 읽은 mountain jsonb를 검증한다. id·name 1–200자, region 0–200자, nameEn 선택(200자 이하),
 * 고도 −500–9000 m 유한수, 정상 좌표 범위. 알려진 필드만 복사하고 깨졌으면 null.
 */
export const decodeMountain = (raw: unknown): Mountain | null => {
  if (!isRecord(raw)) {
    return null;
  }

  const summit = decodeSummit(raw.summit);
  const hasNameEn = raw.nameEn !== undefined && raw.nameEn !== null;

  if (
    summit === null ||
    !isTextInRange(raw.id, 1) ||
    !isTextInRange(raw.name, 1) ||
    !isTextInRange(raw.region, 0) ||
    !isFiniteInRange(raw.elevation, MIN_ELEVATION, MAX_ELEVATION)
  ) {
    return null;
  }

  if (hasNameEn && !isTextInRange(raw.nameEn, 0)) {
    return null;
  }

  const mountain: Mountain = {
    id: raw.id,
    name: raw.name,
    elevation: raw.elevation,
    region: raw.region,
    summit,
  };

  if (hasNameEn && typeof raw.nameEn === 'string') {
    mountain.nameEn = raw.nameEn;
  }

  return mountain;
};

/** 서버에 보낼 mountain jsonb: 알려진 필드만 복사한다 (런타임 여분 필드가 4 KB 제한을 잡아먹지 않게) */
export const encodeMountain = (mountain: Mountain): Mountain => {
  const encoded: Mountain = {
    id: mountain.id,
    name: mountain.name,
    elevation: mountain.elevation,
    region: mountain.region,
    summit: { lng: mountain.summit.lng, lat: mountain.summit.lat },
  };

  if (mountain.nameEn !== undefined) {
    encoded.nameEn = mountain.nameEn;
  }

  return encoded;
};
