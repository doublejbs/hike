import type { GeoPoint } from '../../model/GeoPoint';

/** Terrarium 타일 한 변의 픽셀 수 */
export const TILE_SIZE = 256;

/** Web Mercator가 표현할 수 있는 최대 위도 */
const MAX_MERCATOR_LATITUDE = 85.05112878;

interface TileCoordinate {
  x: number;
  y: number;
  z: number;
  /** 타일 내부 픽셀 좌표 (0–255 정수) */
  pixelX: number;
  pixelY: number;
}

/** Terrarium 인코딩 RGB를 고도(m)로 디코드한다 */
export const decodeElevation = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

interface WorldPixel {
  x: number;
  y: number;
}

/** 좌표를 256px Web Mercator 연속(실수) 월드 픽셀 좌표로 변환한다. 위도는 Mercator 한계로 묶는다 */
export const toWorldPixel = (point: GeoPoint, zoom: number): WorldPixel => {
  const worldSize = 2 ** zoom * TILE_SIZE;
  const lat = Math.max(-MAX_MERCATOR_LATITUDE, Math.min(MAX_MERCATOR_LATITUDE, point.lat));
  const latRad = (lat * Math.PI) / 180;
  const normalizedX = (point.lng + 180) / 360;
  const normalizedY = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2;

  return { x: normalizedX * worldSize, y: normalizedY * worldSize };
};

/** 좌표를 256px Web Mercator 타일·픽셀 좌표로 변환한다 */
export const toTileCoordinate = (point: GeoPoint, zoom: number): TileCoordinate => {
  const worldSize = 2 ** zoom * TILE_SIZE;
  const pixel = toWorldPixel(point, zoom);
  const worldX = Math.max(0, Math.min(worldSize - 1, Math.floor(pixel.x)));
  const worldY = Math.max(0, Math.min(worldSize - 1, Math.floor(pixel.y)));

  return {
    x: Math.floor(worldX / TILE_SIZE),
    y: Math.floor(worldY / TILE_SIZE),
    z: zoom,
    pixelX: worldX % TILE_SIZE,
    pixelY: worldY % TILE_SIZE,
  };
};
