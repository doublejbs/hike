import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Rgb } from '@shared/util/Color';
import { TILE_SIZE, toWorldPixel } from '@shared/domain/elevation/TerrariumCodec';
import { SATELLITE_TILES } from '@renderer/map/MapStyle';
import type { TileKey } from '@renderer/util/TileCover';
import { toTileKeyString } from '@renderer/util/TileCover';

/** 동시에 내려받는 타일 수 */
const MAX_CONCURRENT_FETCHES = 6;
/** 디코드한 타일 캐시 상한 (256×256 RGBA ≈ 256 KB/장) */
const MAX_CACHED_TILES = 96;
/** 평균을 내는 정사각형 반경 (픽셀, 1이면 3×3) */
const SAMPLE_RADIUS = 1;
const RGBA_STRIDE = 4;
const GREEN_OFFSET = 1;
const BLUE_OFFSET = 2;

export interface ImageryTileSet {
  zoom: number;
  /** 불러오지 못한 타일 수 */
  missingCount: number;
  /** 지점 주변 픽셀 평균색. 해당 타일이 없으면 null */
  sampleColor: (point: GeoPoint) => Rgb | null;
}

const buildTileUrl = (key: TileKey): string =>
  SATELLITE_TILES.replace('{z}', String(key.z)).replace('{y}', String(key.y)).replace('{x}', String(key.x));

const decodeTile = async (blob: Blob): Promise<Uint8ClampedArray> => {
  const bitmap = await createImageBitmap(blob);

  // 그리기 중 예외가 나도 비트맵 메모리를 바로 돌려준다
  try {
    const canvas = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
    const context = canvas.getContext('2d', { willReadFrequently: true });

    if (!context) {
      throw new Error('위성영상 타일을 디코드할 수 없습니다.');
    }

    context.drawImage(bitmap, 0, 0, TILE_SIZE, TILE_SIZE);

    return context.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  } finally {
    bitmap.close();
  }
};

const throwIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new DOMException('취소되었습니다.', 'AbortError');
  }
};

/**
 * Esri World Imagery 타일을 내려받아 픽셀 색을 읽는다 (나무 위치·색 판정용).
 * 디코드된 타일은 LRU로 캐시해 경로를 조금 바꿔도 다시 받지 않는다.
 */
class ImagerySampler {
  private readonly cache = new Map<string, Uint8ClampedArray>();

  /** keys 타일을 불러온다. 실패한 타일은 건너뛰고 missingCount로 알린다. signal이 취소되면 AbortError */
  loadTiles = async (keys: TileKey[], zoom: number, signal: AbortSignal): Promise<ImageryTileSet> => {
    const loaded = new Map<string, Uint8ClampedArray>();
    const queue = keys.slice();
    let missingCount = 0;

    const runWorker = async (): Promise<void> => {
      for (let key = queue.shift(); key; key = queue.shift()) {
        throwIfAborted(signal);

        const id = toTileKeyString(key);
        const data = await this.loadTile(key, id, signal);

        if (data) {
          loaded.set(id, data);
        } else {
          missingCount += 1;
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_FETCHES, keys.length) }, runWorker));
    throwIfAborted(signal);

    return { zoom, missingCount, sampleColor: (point) => this.sampleAverage(loaded, point, zoom) };
  };

  private loadTile = async (key: TileKey, id: string, signal: AbortSignal): Promise<Uint8ClampedArray | null> => {
    const cached = this.cache.get(id);

    if (cached) {
      // 최근 사용으로 갱신
      this.cache.delete(id);
      this.cache.set(id, cached);

      return cached;
    }

    try {
      const response = await fetch(buildTileUrl(key), { signal });

      if (!response.ok) {
        return null;
      }

      const data = await decodeTile(await response.blob());

      this.remember(id, data);

      return data;
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }

      return null;
    }
  };

  private remember = (id: string, data: Uint8ClampedArray): void => {
    this.cache.set(id, data);

    while (this.cache.size > MAX_CACHED_TILES) {
      const oldest = this.cache.keys().next().value;

      if (oldest === undefined) {
        break;
      }

      this.cache.delete(oldest);
    }
  };

  private sampleAverage = (tiles: Map<string, Uint8ClampedArray>, point: GeoPoint, zoom: number): Rgb | null => {
    const pixel = toWorldPixel(point, zoom);
    const worldX = Math.floor(pixel.x);
    const worldY = Math.floor(pixel.y);
    const tileX = Math.floor(worldX / TILE_SIZE);
    const tileY = Math.floor(worldY / TILE_SIZE);
    const data = tiles.get(toTileKeyString({ x: tileX, y: tileY, z: zoom }));

    if (!data) {
      return null;
    }

    // 타일 경계를 넘는 이웃 픽셀은 같은 타일 안으로 묶는다 (3×3 평균이라 영향이 작다)
    const centerX = worldX - tileX * TILE_SIZE;
    const centerY = worldY - tileY * TILE_SIZE;
    let red = 0;
    let green = 0;
    let blue = 0;
    let count = 0;

    for (let dy = -SAMPLE_RADIUS; dy <= SAMPLE_RADIUS; dy += 1) {
      for (let dx = -SAMPLE_RADIUS; dx <= SAMPLE_RADIUS; dx += 1) {
        const x = Math.min(TILE_SIZE - 1, Math.max(0, centerX + dx));
        const y = Math.min(TILE_SIZE - 1, Math.max(0, centerY + dy));
        const offset = (y * TILE_SIZE + x) * RGBA_STRIDE;

        red += data[offset] ?? 0;
        green += data[offset + GREEN_OFFSET] ?? 0;
        blue += data[offset + BLUE_OFFSET] ?? 0;
        count += 1;
      }
    }

    return [red / count, green / count, blue / count];
  };
}

export const imagerySampler = new ImagerySampler();
