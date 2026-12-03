import type { Building } from '../../model/Building';
import type { GeoPoint } from '../../model/GeoPoint';
import { MIN_CLOSED_RING_POINTS } from '../../model/GeometryLimits';
import { isRecord } from '../../util/TypeGuard';

type Tags = Record<string, string>;

/** 응답에서 받을 최대 건물 수 */
export const MAX_BUILDINGS = 3000;
/** 높이 정보가 없을 때 쓰는 기본 높이 (m) */
export const DEFAULT_BUILDING_HEIGHT = 6;

const METERS_PER_LEVEL = 3;
const MIN_BUILDING_HEIGHT = 2;
const MAX_BUILDING_HEIGHT = 150;
/** "12", "12 m", "7.5m", "4,5" 형태의 앞쪽 숫자 */
const LEADING_NUMBER = /^\s*(\d+(?:[.,]\d+)?)\s*(?:m|meters?|미터)?\s*$/i;

const readTags = (value: unknown): Tags => {
  const tags: Tags = {};

  if (!isRecord(value)) {
    return tags;
  }

  for (const [key, tagValue] of Object.entries(value)) {
    if (typeof tagValue === 'string') {
      tags[key] = tagValue;
    }
  }

  return tags;
};

/** 양수로 읽히는 숫자 문자열만 받는다 */
const readPositiveNumber = (text: string | undefined): number | null => {
  if (text === undefined) {
    return null;
  }

  const match = LEADING_NUMBER.exec(text);

  if (!match?.[1]) {
    return null;
  }

  const value = Number(match[1].replace(',', '.'));

  return Number.isFinite(value) && value > 0 ? value : null;
};

const clampHeight = (height: number): number =>
  Math.min(MAX_BUILDING_HEIGHT, Math.max(MIN_BUILDING_HEIGHT, height));

/** height 태그 → building:levels × 3 → 기본값 순으로 높이(m)를 정하고 2–150 m로 자른다 */
export const parseBuildingHeight = (tags: Tags): number => {
  const height = readPositiveNumber(tags.height);

  if (height !== null) {
    return clampHeight(height);
  }

  const levels = readPositiveNumber(tags['building:levels']);

  if (levels !== null) {
    return clampHeight(levels * METERS_PER_LEVEL);
  }

  return DEFAULT_BUILDING_HEIGHT;
};

const readPoint = (value: unknown): GeoPoint | null => {
  if (!isRecord(value)) {
    return null;
  }

  const { lat, lon } = value;

  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }

  return { lng: lon, lat };
};

/** 좌표가 모두 유효하고 첫 점 = 끝 점인 4점 이상 링만 돌려준다 */
const readClosedRing = (value: unknown): GeoPoint[] | null => {
  if (!Array.isArray(value) || value.length < MIN_CLOSED_RING_POINTS) {
    return null;
  }

  const ring: GeoPoint[] = [];

  for (const item of value) {
    const point = readPoint(item);

    if (!point) {
      return null;
    }

    ring.push(point);
  }

  const first = ring[0]!;
  const last = ring[ring.length - 1]!;

  if (first.lng !== last.lng || first.lat !== last.lat) {
    return null;
  }

  return ring;
};

const parseBuilding = (element: unknown): Building | null => {
  if (!isRecord(element) || element.type !== 'way' || typeof element.id !== 'number') {
    return null;
  }

  const tags = readTags(element.tags);

  if (!tags.building || tags.building === 'no') {
    return null;
  }

  const ring = readClosedRing(element.geometry);

  if (!ring) {
    return null;
  }

  const building: Building = { id: `way/${element.id}`, ring, height: parseBuildingHeight(tags) };
  const name = tags.name ?? tags['name:ko'] ?? tags['name:en'];

  if (name) {
    building.name = name;
  }

  return building;
};

/** Overpass `way["building"]` + `out geom` 응답을 Building[]로 바꾼다. 같은 id는 한 번만, 최대 maxCount동 */
export const parseBuildingResponse = (json: unknown, maxCount: number = MAX_BUILDINGS): Building[] => {
  if (!isRecord(json) || !Array.isArray(json.elements)) {
    return [];
  }

  const buildings: Building[] = [];
  const seen = new Set<string>();

  for (const element of json.elements as unknown[]) {
    if (buildings.length >= maxCount) {
      break;
    }

    const building = parseBuilding(element);

    if (!building || seen.has(building.id)) {
      continue;
    }

    seen.add(building.id);
    buildings.push(building);
  }

  return buildings;
};

/** Overpass 응답의 원시 원소 수 (파싱에서 버려지는 원소도 센다 — 질의 개수 상한 도달 판정용) */
export const countResponseElements = (json: unknown): number =>
  isRecord(json) && Array.isArray(json.elements) ? json.elements.length : 0;
