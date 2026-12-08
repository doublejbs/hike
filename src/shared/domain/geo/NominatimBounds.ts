import type { BoundingBox } from '../../model/BoundingBox';

const BOUNDING_BOX_LENGTH = 4;
const MAX_LAT = 90;
const MAX_LNG = 180;

const toCoordinate = (value: unknown): number => {
  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    return Number(value);
  }

  return Number.NaN;
};

/**
 * Nominatim `boundingbox`([남, 북, 서, 동] — 보통 문자열 4개)를 숫자 범위로 해석한다.
 * 하나라도 숫자가 아니거나 범위를 벗어나거나 남>북·서>동이면 undefined.
 */
export const parseNominatimBoundingBox = (value: unknown): BoundingBox | undefined => {
  if (!Array.isArray(value) || value.length !== BOUNDING_BOX_LENGTH) {
    return undefined;
  }

  const [south, north, west, east] = value.map(toCoordinate) as [number, number, number, number];
  const isAllFinite = [south, north, west, east].every((coordinate) => Number.isFinite(coordinate));

  if (!isAllFinite) {
    return undefined;
  }

  const isLatValid = Math.abs(south) <= MAX_LAT && Math.abs(north) <= MAX_LAT && south <= north;
  const isLngValid = Math.abs(west) <= MAX_LNG && Math.abs(east) <= MAX_LNG && west <= east;

  if (!isLatValid || !isLngValid) {
    return undefined;
  }

  return { south, north, west, east };
};
