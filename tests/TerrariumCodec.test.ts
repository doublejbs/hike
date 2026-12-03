import { describe, expect, it } from 'vitest';
import { decodeElevation, toTileCoordinate, toWorldPixel } from '@shared/domain/elevation/TerrariumCodec';

describe('TerrariumCodec', () => {
  it('RGB를 고도로 디코드한다', () => {
    expect(decodeElevation(128, 0, 0)).toBe(0);
    expect(decodeElevation(134, 208, 0)).toBe(1744);
    expect(decodeElevation(128, 0, 128)).toBe(0.5);
    expect(decodeElevation(127, 255, 0)).toBe(-1);
  });

  it('좌표를 타일·픽셀 좌표로 변환한다', () => {
    expect(toTileCoordinate({ lng: 0, lat: 0 }, 1)).toEqual({ x: 1, y: 1, z: 1, pixelX: 0, pixelY: 0 });

    const tile = toTileCoordinate({ lng: 126.9882, lat: 37.6584 }, 12);

    expect(tile.z).toBe(12);
    expect(tile.x).toBe(3492);
    expect(tile.y).toBe(1584);
    expect(tile.pixelX).toBeGreaterThanOrEqual(0);
    expect(tile.pixelX).toBeLessThan(256);
    expect(tile.pixelY).toBeGreaterThanOrEqual(0);
    expect(tile.pixelY).toBeLessThan(256);
  });

  it('경도 ±180, 극지방 위도에서도 타일 범위를 벗어나지 않는다', () => {
    const east = toTileCoordinate({ lng: 180, lat: 89.9 }, 3);

    expect(east.x).toBe(7);
    expect(east.y).toBe(0);
    expect(east.pixelX).toBeLessThan(256);

    const south = toTileCoordinate({ lng: -180, lat: -89.9 }, 3);

    expect(south.x).toBe(0);
    expect(south.y).toBe(7);
    expect(south.pixelY).toBeLessThan(256);
  });

  it('좌표를 연속 월드 픽셀 좌표로 변환한다', () => {
    expect(toWorldPixel({ lng: 0, lat: 0 }, 1)).toEqual({ x: 256, y: 256 });
    expect(toWorldPixel({ lng: -180, lat: 0 }, 0)).toEqual({ x: 0, y: 128 });

    const point = { lng: 126.9882, lat: 37.6584 };
    const pixel = toWorldPixel(point, 12);
    const tile = toTileCoordinate(point, 12);

    expect(Math.floor(pixel.x)).toBe(tile.x * 256 + tile.pixelX);
    expect(Math.floor(pixel.y)).toBe(tile.y * 256 + tile.pixelY);
  });

  it('월드 픽셀 좌표는 극지방 위도를 Mercator 한계로 묶는다', () => {
    expect(toWorldPixel({ lng: 0, lat: 89.9 }, 0).y).toBeCloseTo(0, 6);
    expect(toWorldPixel({ lng: 0, lat: -89.9 }, 0).y).toBeCloseTo(256, 6);
  });
});
