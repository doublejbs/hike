import type { GeoPoint } from '@shared/model/GeoPoint';
import { removeElevationSpikes } from '@shared/domain/elevation/ElevationSpikeFilter';
import {
  decodeElevation,
  TILE_SIZE,
  toTileCoordinate,
  toWorldPixel,
} from '@shared/domain/elevation/TerrariumCodec';

const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const PRIMARY_ZOOM = 14;
const FALLBACK_ZOOM = 13;
const MAX_CACHED_TILES = 96;
/** 픽셀 중심 기준으로 보간하기 위해 월드 픽셀 좌표에서 빼는 값 */
const PIXEL_CENTER_OFFSET = 0.5;
/** RGBA 한 픽셀의 바이트 수 */
const RGBA_STRIDE = 4;
const GREEN_OFFSET = 1;
const BLUE_OFFSET = 2;

interface DecodedTile {
  /** TILE_SIZE × TILE_SIZE 고도(m) */
  heights: Float32Array;
}

interface ElevationSampleResult {
  /** 지점별 고도(m). 고도를 구하지 못한 지점은 가장 가까운 앞(없으면 뒤) 지점 값으로 채운다 */
  elevations: number[];
  /** 고도 타일을 불러오지 못해 채워 넣은 지점 수 */
  missingCount: number;
}

interface ElevationValuesResult {
  /** 지점별 고도(m). 고도 타일을 불러오지 못한 지점은 null (채우지 않는다) */
  values: Array<number | null>;
  /** null인 지점 수 */
  missingCount: number;
  /** 불러온 고도 타일 수 (0이면 전부 실패) */
  loadedTileCount: number;
}

/** 취소되었으면 signal.reason(AbortError)으로 멈춘다 */
const throwIfAborted = (signal?: AbortSignal): void => {
  signal?.throwIfAborted();
};

/**
 * promise를 기다리되 signal이 취소되면 바로 AbortError로 멈춘다.
 * 타일 요청 자체는 다른 호출과 합쳐져 있을 수 있어 끊지 않는다 (끝나면 캐시에 남는다).
 */
const waitUnlessAborted = async <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) {
    return promise;
  }

  throwIfAborted(signal);

  let handleAbort = (): void => undefined;
  const aborted = new Promise<never>((_, reject) => {
    handleAbort = () => {
      reject(
        signal.reason instanceof Error ? signal.reason : new DOMException('취소되었습니다.', 'AbortError'),
      );
    };
    signal.addEventListener('abort', handleAbort, { once: true });
  });

  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener('abort', handleAbort);
  }
};

const toTileKey = (z: number, x: number, y: number): string => `${z}/${x}/${y}`;

/** 보간용 연속 월드 픽셀 좌표 (픽셀 중심 기준) */
const toSamplePixel = (point: GeoPoint, zoom: number): { x: number; y: number } => {
  const pixel = toWorldPixel(point, zoom);

  return { x: pixel.x - PIXEL_CENTER_OFFSET, y: pixel.y - PIXEL_CENTER_OFFSET };
};

/** 빠진 값(null)을 앞 값, 맨 앞이면 처음 나오는 유효 값으로 채운다 */
const fillMissing = (values: Array<number | null>): number[] => {
  const firstValid = values.find((value): value is number => value !== null) ?? 0;
  let previous = firstValid;

  return values.map((value) => {
    if (value === null) {
      return previous;
    }

    previous = value;

    return value;
  });
};

const decodeImage = async (blob: Blob): Promise<DecodedTile> => {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) {
    bitmap.close();
    throw new Error('고도 타일을 디코드할 수 없습니다.');
  }

  context.drawImage(bitmap, 0, 0);
  bitmap.close();

  const { data } = context.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
  const heights = new Float32Array(TILE_SIZE * TILE_SIZE);

  for (let i = 0; i < heights.length; i += 1) {
    const offset = i * RGBA_STRIDE;

    heights[i] = decodeElevation(
      data[offset] ?? 0,
      data[offset + GREEN_OFFSET] ?? 0,
      data[offset + BLUE_OFFSET] ?? 0,
    );
  }

  return { heights: removeElevationSpikes(heights, TILE_SIZE) };
};

/**
 * AWS Terrain Tiles(Terrarium PNG)에서 지점 고도를 샘플링한다.
 * 디코드된 타일은 LRU로 캐시하고, 같은 타일의 동시 요청은 하나로 합친다.
 * 한 번의 호출에 필요한 타일은 호출 동안 별도로 붙잡아 두므로 LRU 축출의 영향을 받지 않는다.
 */
export class ElevationSampler {
  private readonly cache = new Map<string, DecodedTile>();

  private readonly pending = new Map<string, Promise<DecodedTile>>();

  /**
   * 여러 지점의 고도(m)를 bilinear 보간으로 구한다.
   * 타일을 하나도 불러오지 못하면 reject하고, 일부만 실패하면 missingCount로 알린다. signal이 취소되면 AbortError.
   */
  sampleElevations = async (points: GeoPoint[], signal?: AbortSignal): Promise<ElevationSampleResult> => {
    const { values, missingCount, loadedTileCount } = await this.sampleElevationValues(points, signal);

    if (values.length === 0) {
      return { elevations: [], missingCount: 0 };
    }

    if (loadedTileCount === 0) {
      throw new Error('고도 타일을 하나도 불러오지 못했습니다.');
    }

    if (missingCount === values.length) {
      throw new Error('경로 구간의 고도 데이터를 불러오지 못했습니다.');
    }

    return { elevations: fillMissing(values), missingCount };
  };

  /**
   * 여러 지점의 고도(m)를 구하되 빠진 지점은 채우지 않고 null로 둔다 (지점마다 쓸지 말지 호출자가 정한다).
   * 타일을 불러오지 못해도 reject하지 않는다. signal이 취소되면 AbortError.
   */
  sampleElevationValues = async (
    points: GeoPoint[],
    signal?: AbortSignal,
  ): Promise<ElevationValuesResult> => {
    throwIfAborted(signal);

    if (points.length === 0) {
      return { values: [], missingCount: 0, loadedTileCount: 0 };
    }

    const canLoadPrimary = await waitUnlessAborted(this.canLoadZoom(points[0]!, PRIMARY_ZOOM), signal);
    const zoom = canLoadPrimary ? PRIMARY_ZOOM : FALLBACK_ZOOM;
    const needed = new Set<string>();

    points.forEach((point) => {
      this.collectTileKeys(point, zoom).forEach((key) => needed.add(key));
    });

    const tiles = await waitUnlessAborted(this.loadTiles([...needed]), signal);
    const values = points.map((point) => this.sampleLoaded(tiles, point, zoom));

    return {
      values,
      missingCount: values.filter((value) => value === null).length,
      loadedTileCount: tiles.size,
    };
  };

  /** 필요한 타일을 모두 불러와 이번 호출 전용 맵에 붙잡아 둔다. 실패한 타일은 빠진다 */
  private loadTiles = async (keys: string[]): Promise<Map<string, DecodedTile>> => {
    const results = await Promise.allSettled(keys.map((key) => this.loadTile(key)));
    const tiles = new Map<string, DecodedTile>();

    results.forEach((result, index) => {
      const key = keys[index];

      if (result.status === 'fulfilled' && key !== undefined) {
        tiles.set(key, result.value);
      }
    });

    return tiles;
  };

  private canLoadZoom = async (point: GeoPoint, zoom: number): Promise<boolean> => {
    const tile = toTileCoordinate(point, zoom);

    try {
      await this.loadTile(toTileKey(zoom, tile.x, tile.y));

      return true;
    } catch {
      return false;
    }
  };

  /** bilinear 보간에 필요한 (최대 4개) 타일 키 */
  private collectTileKeys = (point: GeoPoint, zoom: number): string[] => {
    const pixel = toSamplePixel(point, zoom);
    const tileCount = 2 ** zoom;
    const keys = new Set<string>();
    const anchor = toTileCoordinate(point, zoom);

    keys.add(toTileKey(zoom, anchor.x, anchor.y));

    [Math.floor(pixel.x), Math.floor(pixel.x) + 1].forEach((px) => {
      [Math.floor(pixel.y), Math.floor(pixel.y) + 1].forEach((py) => {
        const tileX = Math.min(tileCount - 1, Math.max(0, Math.floor(px / TILE_SIZE)));
        const tileY = Math.min(tileCount - 1, Math.max(0, Math.floor(py / TILE_SIZE)));

        keys.add(toTileKey(zoom, tileX, tileY));
      });
    });

    return [...keys];
  };

  private readPixel = (
    tiles: Map<string, DecodedTile>,
    zoom: number,
    worldX: number,
    worldY: number,
  ): number | null => {
    const maxPixel = TILE_SIZE * 2 ** zoom - 1;
    const px = Math.min(maxPixel, Math.max(0, worldX));
    const py = Math.min(maxPixel, Math.max(0, worldY));
    const tileX = Math.floor(px / TILE_SIZE);
    const tileY = Math.floor(py / TILE_SIZE);
    const tile = tiles.get(toTileKey(zoom, tileX, tileY));

    if (!tile) {
      return null;
    }

    return tile.heights[(py - tileY * TILE_SIZE) * TILE_SIZE + (px - tileX * TILE_SIZE)] ?? null;
  };

  private sampleLoaded = (tiles: Map<string, DecodedTile>, point: GeoPoint, zoom: number): number | null => {
    const pixel = toSamplePixel(point, zoom);
    const x0 = Math.floor(pixel.x);
    const y0 = Math.floor(pixel.y);
    const fx = pixel.x - x0;
    const fy = pixel.y - y0;
    const h00 = this.readPixel(tiles, zoom, x0, y0);
    const h10 = this.readPixel(tiles, zoom, x0 + 1, y0) ?? h00;
    const h01 = this.readPixel(tiles, zoom, x0, y0 + 1) ?? h00;
    const h11 = this.readPixel(tiles, zoom, x0 + 1, y0 + 1) ?? h10;

    if (h00 === null || h10 === null || h01 === null || h11 === null) {
      // 정확한 픽셀이 없으면 TerrariumCodec 기준 픽셀로 최근접 샘플링한다
      const tile = toTileCoordinate(point, zoom);
      const decoded = tiles.get(toTileKey(zoom, tile.x, tile.y));

      return decoded?.heights[tile.pixelY * TILE_SIZE + tile.pixelX] ?? null;
    }

    const top = h00 + (h10 - h00) * fx;
    const bottom = h01 + (h11 - h01) * fx;

    return top + (bottom - top) * fy;
  };

  /** 캐시 적중 시 LRU 순서를 갱신한다 */
  private touch = (key: string): DecodedTile | undefined => {
    const tile = this.cache.get(key);

    if (tile) {
      this.cache.delete(key);
      this.cache.set(key, tile);
    }

    return tile;
  };

  private loadTile = async (key: string): Promise<DecodedTile> => {
    const cached = this.touch(key);

    if (cached) {
      return cached;
    }

    const inFlight = this.pending.get(key);

    if (inFlight) {
      return inFlight;
    }

    const request = this.fetchTile(key);

    this.pending.set(key, request);

    try {
      return await request;
    } finally {
      this.pending.delete(key);
    }
  };

  private fetchTile = async (key: string): Promise<DecodedTile> => {
    const response = await fetch(`${TERRARIUM_URL}/${key}.png`);

    if (!response.ok) {
      throw new Error(`고도 타일을 불러오지 못했습니다 (${response.status}).`);
    }

    const tile = await decodeImage(await response.blob());

    this.cache.set(key, tile);

    while (this.cache.size > MAX_CACHED_TILES) {
      const oldest = this.cache.keys().next().value;

      if (oldest === undefined) {
        break;
      }

      this.cache.delete(oldest);
    }

    return tile;
  };
}

export const elevationSampler = new ElevationSampler();
