import { TILE_SIZE, toWorldPixel } from '../../src/shared/domain/elevation/TerrariumCodec';
import type { GeoPoint } from '../../src/shared/model/GeoPoint';
import { decodePng, decodeTerrariumElevation } from './TerrariumPng';

/** 산 목록 DEM 줌 (F18) */
export const DEM_ZOOM = 12;

/** 디코드한 타일(한 장 256 KB)을 메모리에 두는 기본 최대 수 */
const DEFAULT_MAX_CACHED_TILES = 256;
const PIXEL_CENTER_OFFSET = 0.5;

export interface DemTileKey {
  z: number;
  x: number;
  y: number;
}

/** 타일 PNG 바이트를 돌려준다 (테스트는 가짜를 넣는다) */
export type DemTileSource = (tile: DemTileKey) => Promise<Uint8Array>;

export interface DemSampler {
  /** 지점마다 DEM 고도(m)를 쌍선형 보간으로 구한다 (입력 순서 그대로) */
  sampleElevations: (points: GeoPoint[]) => Promise<number[]>;
}

interface DemSamplerOptions {
  loadTile: DemTileSource;
  zoom?: number;
  /** 디코드한 타일을 메모리에 두는 최대 수 (LRU) */
  maxCachedTiles?: number;
}

const formatTileKey = ({ z, x, y }: DemTileKey): string => `${z}/${x}/${y}`;

const decodeHeights = (bytes: Uint8Array, key: string): Float32Array => {
  const { width, height, channels, pixels } = decodePng(bytes);

  if (width !== TILE_SIZE || height !== TILE_SIZE) {
    throw new Error(`DEM 타일 크기가 ${TILE_SIZE}×${TILE_SIZE}이 아님: ${key}`);
  }

  const heights = new Float32Array(TILE_SIZE * TILE_SIZE);

  for (let index = 0; index < heights.length; index += 1) {
    const offset = index * channels;

    heights[index] = decodeTerrariumElevation(
      pixels[offset] ?? 0,
      pixels[offset + 1] ?? 0,
      pixels[offset + 2] ?? 0,
    );
  }

  return heights;
};

/** 보간에 쓰는 전역 픽셀 4개 (왼쪽 위 기준)와 가중치 */
interface SamplePlan {
  x0: number;
  y0: number;
  fx: number;
  fy: number;
}

/**
 * Terrarium DEM 샘플러. 지점을 전역 픽셀(Web Mercator, 256px 타일)로 바꾸고, 픽셀 중심 기준으로 쌍선형 보간한다.
 * 보간 픽셀이 타일 경계를 넘으면 이웃 타일을 읽는다. 한 번 부를 때 필요한 타일을 모아 한꺼번에 읽는다
 */
export const createDemSampler = ({
  loadTile,
  zoom = DEM_ZOOM,
  maxCachedTiles = DEFAULT_MAX_CACHED_TILES,
}: DemSamplerOptions): DemSampler => {
  const worldPixels = 2 ** zoom * TILE_SIZE;
  const cache = new Map<string, Float32Array>();

  const clampPixel = (value: number): number => Math.max(0, Math.min(worldPixels - 1, value));

  const rememberTile = (key: string, heights: Float32Array): void => {
    cache.delete(key);
    cache.set(key, heights);

    while (cache.size > maxCachedTiles) {
      const oldest = cache.keys().next().value;

      if (oldest === undefined) {
        break;
      }

      cache.delete(oldest);
    }
  };

  const planSample = (point: GeoPoint): SamplePlan => {
    const pixel = toWorldPixel(point, zoom);
    const x = pixel.x - PIXEL_CENTER_OFFSET;
    const y = pixel.y - PIXEL_CENTER_OFFSET;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);

    return { x0, y0, fx: x - x0, fy: y - y0 };
  };

  const toTile = (pixelX: number, pixelY: number): DemTileKey => ({
    z: zoom,
    x: Math.floor(clampPixel(pixelX) / TILE_SIZE),
    y: Math.floor(clampPixel(pixelY) / TILE_SIZE),
  });

  const loadTiles = async (keys: Map<string, DemTileKey>): Promise<Map<string, Float32Array>> => {
    const loaded = new Map<string, Float32Array>();

    await Promise.all(
      [...keys].map(async ([key, tile]) => {
        const cached = cache.get(key);

        if (cached) {
          loaded.set(key, cached);

          return;
        }

        loaded.set(key, decodeHeights(await loadTile(tile), key));
      }),
    );

    loaded.forEach((heights, key) => rememberTile(key, heights));

    return loaded;
  };

  const sampleElevations = async (points: GeoPoint[]): Promise<number[]> => {
    const plans = points.map(planSample);
    const needed = new Map<string, DemTileKey>();

    for (const { x0, y0 } of plans) {
      for (const pixelX of [x0, x0 + 1]) {
        for (const pixelY of [y0, y0 + 1]) {
          const tile = toTile(pixelX, pixelY);

          needed.set(formatTileKey(tile), tile);
        }
      }
    }

    const tiles = await loadTiles(needed);

    const readPixel = (pixelX: number, pixelY: number): number => {
      const clampedX = clampPixel(pixelX);
      const clampedY = clampPixel(pixelY);
      const heights = tiles.get(formatTileKey(toTile(clampedX, clampedY)));

      if (!heights) {
        throw new Error('DEM 타일을 읽지 못했습니다.');
      }

      return heights[(clampedY % TILE_SIZE) * TILE_SIZE + (clampedX % TILE_SIZE)] ?? 0;
    };

    return plans.map(({ x0, y0, fx, fy }) => {
      const top = readPixel(x0, y0) * (1 - fx) + readPixel(x0 + 1, y0) * fx;
      const bottom = readPixel(x0, y0 + 1) * (1 - fx) + readPixel(x0 + 1, y0 + 1) * fx;

      return top * (1 - fy) + bottom * fy;
    });
  };

  return { sampleElevations };
};
