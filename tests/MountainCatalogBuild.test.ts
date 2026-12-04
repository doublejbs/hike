import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { toWorldPixel } from '@shared/domain/elevation/TerrariumCodec';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import { readKfsArchive } from '../scripts/trail-tiles/KfsReader';
import type { KfsData, KfsSegment, KfsSpot } from '../scripts/trail-tiles/KfsReader';
import { createCachedDemTileSource } from '../scripts/mountain-catalog/CachedDemTileSource';
import { createDemSampler } from '../scripts/mountain-catalog/DemSampler';
import type { DemTileKey } from '../scripts/mountain-catalog/DemSampler';
import {
  buildMountainCatalog,
  formatMountainCatalogJson,
  normalizeMountainName,
  resolveRegion,
} from '../scripts/mountain-catalog/MountainCatalogBuilder';
import type { SampleElevations } from '../scripts/mountain-catalog/MountainCatalogBuilder';
import { SummitSource } from '../scripts/mountain-catalog/SummitSource';
import { decodePng, decodeTerrariumElevation } from '../scripts/mountain-catalog/TerrariumPng';

// ---------- PNG 인코더 (테스트 전용) ----------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const writeUint32 = (value: number): number[] => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
];

const buildChunk = (type: string, data: Uint8Array): number[] => [
  ...writeUint32(data.length),
  ...Array.from(type, (char) => char.charCodeAt(0)),
  ...data,
  // 디코더는 CRC를 검사하지 않는다
  0,
  0,
  0,
  0,
];

const predictPaeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);

  if (pa <= pb && pa <= pc) {
    return a;
  }

  return pb <= pc ? b : c;
};

/** 줄마다 filters[row % filters.length] 필터를 적용해 PNG를 만든다 */
const encodePng = (
  width: number,
  height: number,
  channels: 3 | 4,
  pixels: Uint8Array,
  filters: number[] = [0],
  options: { colorType?: number; interlace?: number; bitDepth?: number; splitIdat?: boolean } = {},
): Uint8Array => {
  const stride = width * channels;
  const raw: number[] = [];

  for (let row = 0; row < height; row += 1) {
    const filter = filters[row % filters.length] ?? 0;

    raw.push(filter);

    for (let i = 0; i < stride; i += 1) {
      const value = pixels[row * stride + i] ?? 0;
      const left = i >= channels ? (pixels[row * stride + i - channels] ?? 0) : 0;
      const up = row > 0 ? (pixels[(row - 1) * stride + i] ?? 0) : 0;
      const upLeft = row > 0 && i >= channels ? (pixels[(row - 1) * stride + i - channels] ?? 0) : 0;
      const predictors = [0, left, up, Math.floor((left + up) / 2), predictPaeth(left, up, upLeft)];

      raw.push((value - (predictors[filter] ?? 0) + 256) & 0xff);
    }
  }

  const header = new Uint8Array([
    ...writeUint32(width),
    ...writeUint32(height),
    options.bitDepth ?? 8,
    options.colorType ?? (channels === 3 ? 2 : 6),
    0,
    0,
    options.interlace ?? 0,
  ]);
  const compressed = new Uint8Array(deflateSync(new Uint8Array(raw)));
  const half = Math.floor(compressed.length / 2);
  const idatChunks = options.splitIdat
    ? [...buildChunk('IDAT', compressed.slice(0, half)), ...buildChunk('IDAT', compressed.slice(half))]
    : buildChunk('IDAT', compressed);

  return new Uint8Array([
    ...PNG_SIGNATURE,
    ...buildChunk('IHDR', header),
    ...idatChunks,
    ...buildChunk('IEND', new Uint8Array()),
  ]);
};

/** 결정적인 의사 난수 픽셀 */
const createPixels = (length: number): Uint8Array =>
  Uint8Array.from({ length }, (_, index) => (index * 73 + ((index * index) % 31) * 7) & 0xff);

/** 고도 → Terrarium RGB */
const encodeTerrarium = (elevation: number): [number, number, number] => {
  const value = elevation + 32768;
  const whole = Math.floor(value);

  return [Math.floor(whole / 256), whole % 256, Math.round((value - whole) * 256)];
};

describe('PNG 디코드', () => {
  it.each([3, 4] as const)('채널 %i: 필터 0–4(Paeth 포함)를 모두 풀어 원래 픽셀을 돌려준다', (channels) => {
    const width = 7;
    const height = 10;
    const pixels = createPixels(width * height * channels);
    const png = encodePng(width, height, channels, pixels, [0, 1, 2, 3, 4]);
    const decoded = decodePng(png);

    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.channels).toBe(channels);
    expect(Array.from(decoded.pixels)).toEqual(Array.from(pixels));
  });

  it.each([0, 1, 2, 3, 4])('필터 %i 하나만 쓴 이미지', (filter) => {
    const pixels = createPixels(5 * 4 * 3);
    const decoded = decodePng(encodePng(5, 4, 3, pixels, [filter]));

    expect(Array.from(decoded.pixels)).toEqual(Array.from(pixels));
  });

  it('IDAT가 여러 개로 나뉘어 있어도 이어 붙여 푼다', () => {
    const pixels = createPixels(16 * 16 * 4);
    const decoded = decodePng(encodePng(16, 16, 4, pixels, [4, 2], { splitIdat: true }));

    expect(Array.from(decoded.pixels)).toEqual(Array.from(pixels));
  });

  it('지원하지 않는 형식은 던진다', () => {
    const pixels = createPixels(4 * 4 * 3);

    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow();
    expect(() => decodePng(encodePng(4, 4, 3, pixels, [0], { interlace: 1 }))).toThrow();
    expect(() => decodePng(encodePng(4, 4, 3, pixels, [0], { colorType: 0 }))).toThrow();
    expect(() => decodePng(encodePng(4, 4, 3, pixels, [0], { bitDepth: 16 }))).toThrow();
    expect(() => decodePng(encodePng(4, 4, 3, pixels, [5]))).toThrow();
  });

  it('Terrarium 고도 = R×256 + G + B/256 − 32768', () => {
    expect(decodeTerrariumElevation(128, 0, 0)).toBe(0);
    expect(decodeTerrariumElevation(131, 232, 128)).toBe(1000.5);
    expect(decodeTerrariumElevation(0, 0, 0)).toBe(-32768);
  });
});

// ---------- DEM 샘플링 ----------

const DEM_ZOOM = 12;
const TILE_SIZE = 256;
const BASE_TILE: GeoPoint = { lng: 127, lat: 37.5 };
const baseWorld = toWorldPixel(BASE_TILE, DEM_ZOOM);
const BASE_TILE_X = Math.floor(baseWorld.x / TILE_SIZE);
const BASE_TILE_Y = Math.floor(baseWorld.y / TILE_SIZE);
const ORIGIN_PIXEL_X = (BASE_TILE_X - 1) * TILE_SIZE;
const ORIGIN_PIXEL_Y = (BASE_TILE_Y - 1) * TILE_SIZE;

/** 전역 픽셀 (gx, gy) 중심의 고도: 선형이라 쌍선형 보간 값이 정확히 같은 식을 따른다 */
const computeLinearHeight = (gx: number, gy: number): number =>
  gx - ORIGIN_PIXEL_X + (gy - ORIGIN_PIXEL_Y) * 2;

const buildLinearTile = ({ x, y }: DemTileKey): Uint8Array => {
  const pixels = new Uint8Array(TILE_SIZE * TILE_SIZE * 3);

  for (let row = 0; row < TILE_SIZE; row += 1) {
    for (let column = 0; column < TILE_SIZE; column += 1) {
      const [r, g, b] = encodeTerrarium(computeLinearHeight(x * TILE_SIZE + column, y * TILE_SIZE + row));
      const pixelOffset = (row * TILE_SIZE + column) * 3;

      pixels[pixelOffset] = r;
      pixels[pixelOffset + 1] = g;
      pixels[pixelOffset + 2] = b;
    }
  }

  return encodePng(TILE_SIZE, TILE_SIZE, 3, pixels, [0, 1, 2, 3, 4]);
};

/** 전역 연속 픽셀 좌표 → 경위도 (toWorldPixel의 역) */
const convertFromWorldPixel = (wx: number, wy: number): GeoPoint => {
  const worldSize = 2 ** DEM_ZOOM * TILE_SIZE;
  const lng = (wx / worldSize) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / worldSize;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));

  return { lng, lat };
};

describe('DEM 샘플링', () => {
  it('픽셀 중심 기준 쌍선형 보간, 타일 경계에서는 이웃 타일을 읽는다', async () => {
    const requested: string[] = [];
    const sampler = createDemSampler({
      loadTile: async (tile) => {
        requested.push(`${tile.z}/${tile.x}/${tile.y}`);

        return buildLinearTile(tile);
      },
    });
    const insideX = BASE_TILE_X * TILE_SIZE + 100.25;
    const insideY = BASE_TILE_Y * TILE_SIZE + 50.75;
    // 오른쪽·아래 끝 픽셀 중심(255.5)보다 바깥: 오른쪽·아래 타일의 0번 픽셀과 보간한다
    const edgeX = BASE_TILE_X * TILE_SIZE + 255.8;
    const edgeY = BASE_TILE_Y * TILE_SIZE + 255.9;
    const [inside, edge] = await sampler.sampleElevations([
      convertFromWorldPixel(insideX, insideY),
      convertFromWorldPixel(edgeX, edgeY),
    ]);

    expect(inside).toBeCloseTo(computeLinearHeight(insideX - 0.5, insideY - 0.5), 3);
    expect(edge).toBeCloseTo(computeLinearHeight(edgeX - 0.5, edgeY - 0.5), 3);
    expect(new Set(requested)).toEqual(
      new Set([
        `12/${BASE_TILE_X}/${BASE_TILE_Y}`,
        `12/${BASE_TILE_X + 1}/${BASE_TILE_Y}`,
        `12/${BASE_TILE_X}/${BASE_TILE_Y + 1}`,
        `12/${BASE_TILE_X + 1}/${BASE_TILE_Y + 1}`,
      ]),
    );
  });

  it('같은 타일은 한 번만 읽는다', async () => {
    let count = 0;
    const sampler = createDemSampler({
      loadTile: async (tile) => {
        count += 1;

        return buildLinearTile(tile);
      },
    });
    const point = convertFromWorldPixel(BASE_TILE_X * TILE_SIZE + 128, BASE_TILE_Y * TILE_SIZE + 128);

    await sampler.sampleElevations([point, point]);
    await sampler.sampleElevations([point]);

    expect(count).toBe(1);
  });

  describe('디스크 캐시 타일 받기', () => {
    const directories: string[] = [];

    afterEach(() => {
      directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true }));
    });

    /** PNG 서명으로 시작하는 가짜 타일 바이트 */
    const createPngBytes = (...tail: number[]): Uint8Array => new Uint8Array([...PNG_SIGNATURE, ...tail]);

    /** 캐시 폴더 안의 모든 파일 (상대 경로) */
    const listCacheFiles = (cacheDir: string): string[] =>
      readdirSync(cacheDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(cacheDir.length + 1))
        .sort();

    const createCacheDir = (): string => {
      const directory = mkdtempSync(join(tmpdir(), 'dem-cache-'));

      directories.push(directory);

      return directory;
    };

    it('<z>/<x>/<y>.png로 저장하고 다시 받지 않는다', async () => {
      const cacheDir = createCacheDir();
      const urls: string[] = [];
      const fetchBytes = async (url: string): Promise<Uint8Array> => {
        urls.push(url);

        return createPngBytes(1, 2, 3);
      };
      const first = createCachedDemTileSource({ cacheDir, fetchBytes, retryDelayMs: 0 });
      const bytes = await first.loadTile({ z: 12, x: 3490, y: 1584 });

      expect(Array.from(bytes)).toEqual([...PNG_SIGNATURE, 1, 2, 3]);
      expect(urls).toEqual(['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/3490/1584.png']);
      expect(existsSync(join(cacheDir, '12', '3490', '1584.png'))).toBe(true);
      expect(Array.from(readFileSync(join(cacheDir, '12', '3490', '1584.png')))).toEqual([
        ...PNG_SIGNATURE,
        1,
        2,
        3,
      ]);
      expect(listCacheFiles(cacheDir)).toEqual([join('12', '3490', '1584.png')]);
      expect(first.countFetchedTiles()).toBe(1);

      const second = createCachedDemTileSource({ cacheDir, fetchBytes, retryDelayMs: 0 });

      await second.loadTile({ z: 12, x: 3490, y: 1584 });

      expect(urls).toHaveLength(1);
      expect(second.countFetchedTiles()).toBe(0);
    });

    it('실패하면 2번 재시도하고, 그래도 실패하면 던진다', async () => {
      const cacheDir = createCacheDir();
      let attempts = 0;
      const flaky = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        fetchBytes: async () => {
          attempts += 1;

          if (attempts < 3) {
            throw new Error('네트워크 오류');
          }

          return createPngBytes(9);
        },
      });

      await expect(flaky.loadTile({ z: 12, x: 1, y: 1 })).resolves.toEqual(createPngBytes(9));
      expect(attempts).toBe(3);

      attempts = 0;

      const broken = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        fetchBytes: async () => {
          attempts += 1;
          throw new Error('네트워크 오류');
        },
      });

      await expect(broken.loadTile({ z: 12, x: 2, y: 2 })).rejects.toThrow();
      expect(attempts).toBe(3);
      // 성공한 타일만 남고 실패한 타일·.part 파일은 없다
      expect(listCacheFiles(cacheDir)).toEqual([join('12', '1', '1.png')]);
    });

    it('제한 시간을 넘긴 요청은 실패한 시도로 보고 다시 시도한다', async () => {
      const cacheDir = createCacheDir();
      const signals: AbortSignal[] = [];
      let attempts = 0;
      const source = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        timeoutMs: 20,
        fetchBytes: async (_url, signal) => {
          attempts += 1;
          signals.push(signal);

          if (attempts === 1) {
            // signal을 무시하고 끝나지 않는 요청
            return new Promise<Uint8Array>(() => undefined);
          }

          return createPngBytes(7);
        },
      });

      await expect(source.loadTile({ z: 12, x: 3, y: 3 })).resolves.toEqual(createPngBytes(7));
      expect(attempts).toBe(2);
      expect(signals[0]?.aborted).toBe(true);
      expect(listCacheFiles(cacheDir)).toEqual([join('12', '3', '3.png')]);
    });

    it('모든 시도가 제한 시간을 넘기면 던진다', async () => {
      const cacheDir = createCacheDir();
      let attempts = 0;
      const source = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        timeoutMs: 10,
        fetchBytes: async (_url, signal) => {
          attempts += 1;

          return new Promise<Uint8Array>((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('중단')), { once: true });
          });
        },
      });

      await expect(source.loadTile({ z: 12, x: 4, y: 4 })).rejects.toThrow();
      expect(attempts).toBe(3);
      expect(listCacheFiles(cacheDir)).toEqual([]);
    });

    it('PNG 서명이 아닌 응답은 캐시에 넣지 않고 실패한 시도로 본다', async () => {
      const cacheDir = createCacheDir();
      let attempts = 0;
      const source = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        fetchBytes: async () => {
          attempts += 1;

          return attempts < 3 ? strToU8('<Error>AccessDenied</Error>') : createPngBytes(5);
        },
      });

      await expect(source.loadTile({ z: 12, x: 5, y: 5 })).resolves.toEqual(createPngBytes(5));
      expect(attempts).toBe(3);
      expect(source.countFetchedTiles()).toBe(1);

      attempts = 0;

      const alwaysHtml = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        fetchBytes: async () => {
          attempts += 1;

          return strToU8('<html></html>');
        },
      });

      await expect(alwaysHtml.loadTile({ z: 12, x: 6, y: 6 })).rejects.toThrow();
      expect(attempts).toBe(3);
      expect(listCacheFiles(cacheDir)).toEqual([join('12', '5', '5.png')]);
    });

    it('동시 요청은 최대 8개', async () => {
      const cacheDir = createCacheDir();
      let active = 0;
      let maxActive = 0;
      const source = createCachedDemTileSource({
        cacheDir,
        retryDelayMs: 0,
        fetchBytes: async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;

          return createPngBytes(0);
        },
      });

      await Promise.all(Array.from({ length: 20 }, (_, index) => source.loadTile({ z: 12, x: index, y: 0 })));

      expect(maxActive).toBe(8);
      expect(source.countFetchedTiles()).toBe(20);
    });
  });
});

// ---------- 산 목록 만들기 ----------

/** 기준점에서 동·북으로 미터만큼 떨어진 점 */
const ORIGIN: GeoPoint = { lng: 127.2, lat: 37.6 };
const METERS_PER_DEGREE_LAT = 111_195;
const offsetPoint = (eastMeters: number, northMeters: number, origin: GeoPoint = ORIGIN): GeoPoint => ({
  lng: origin.lng + eastMeters / (METERS_PER_DEGREE_LAT * Math.cos((origin.lat * Math.PI) / 180)),
  lat: origin.lat + northMeters / METERS_PER_DEGREE_LAT,
});

const formatPointKey = (point: GeoPoint): string => `${point.lng.toFixed(7)},${point.lat.toFixed(7)}`;

/** 표에 있는 점은 그 고도, 없으면 기본 100 m */
const createFakeElevation = (
  table: Array<[GeoPoint, number]> = [],
): SampleElevations & { calls: GeoPoint[][] } => {
  const map = new Map(table.map(([point, elevation]) => [formatPointKey(point), elevation]));
  const calls: GeoPoint[][] = [];
  const sample = async (points: GeoPoint[]): Promise<number[]> => {
    calls.push(points);

    return points.map((point) => map.get(formatPointKey(point)) ?? 100);
  };

  return Object.assign(sample, { calls });
};

const createKfsSegment = (code: string, points: GeoPoint[], mountainName?: string): KfsSegment => ({
  mountainCode: code,
  serial: 1,
  paths: [points],
  ...(mountainName === undefined ? {} : { mountainName }),
});

const createKfsSpot = (code: string, point: GeoPoint, fields: Partial<KfsSpot> = {}): KfsSpot => ({
  mountainCode: code,
  serial: 1,
  details: [],
  point,
  ...fields,
});

const createPeak = (id: string, name: string, point: GeoPoint, elevation?: number): Poi => ({
  id,
  kind: PoiKind.PEAK,
  name,
  point,
  ...(elevation === undefined ? {} : { elevation }),
});

const TRAIL_A = [offsetPoint(0, 0), offsetPoint(500, 0), offsetPoint(1000, 500)];

const buildCatalog = async (
  kfs: KfsData,
  {
    peaks = [],
    curated = [],
    elevation = createFakeElevation(),
  }: { peaks?: Poi[]; curated?: Mountain[]; elevation?: SampleElevations } = {},
) =>
  buildMountainCatalog({
    kfs,
    peaks,
    curated,
    builtAt: '2026-12-04T00:00:00.000Z',
    sampleElevations: elevation,
  });

describe('지역·이름 규칙', () => {
  it('산 코드 앞 두 자리로 시·도를 정한다', () => {
    expect(resolveRegion('111100101')).toBe('서울');
    expect(resolveRegion('261100101')).toBe('부산');
    expect(resolveRegion('361100101')).toBe('세종');
    expect(resolveRegion('421100101')).toBe('강원');
    expect(resolveRegion('511100101')).toBe('강원');
    expect(resolveRegion('451100101')).toBe('전북');
    expect(resolveRegion('521100101')).toBe('전북');
    expect(resolveRegion('491100101')).toBe('제주');
    expect(resolveRegion('501100101')).toBe('제주');
    expect(resolveRegion('481100101')).toBe('경남');
    expect(resolveRegion('991100101')).toBeNull();
    expect(resolveRegion('1')).toBeNull();
  });

  it('이름 정규화: 공백과 괄호(내용 포함)를 지운다', () => {
    expect(normalizeMountainName(' 북 한산 ')).toBe('북한산');
    expect(normalizeMountainName('관악산(연주대)')).toBe('관악산');
    expect(normalizeMountainName('금 산 (錦山) 정상')).toBe('금산정상');
  });
});

describe('산 목록 만들기', () => {
  it('출력 형식: id·이름·고도·지역·정상(소수 6자리), 산 코드 순, nameEn 없음', async () => {
    const elevation = createFakeElevation([[TRAIL_A[2] as GeoPoint, 812.6]]);
    const { catalog } = await buildCatalog(
      {
        segments: [
          createKfsSegment('421100101', [offsetPoint(0, 9000), offsetPoint(100, 9000)], '나중산'),
          createKfsSegment('111100101', TRAIL_A, '먼저산'),
        ],
        spots: [],
      },
      { elevation },
    );

    expect(catalog.version).toBe(1);
    expect(catalog.builtAt).toBe('2026-12-04T00:00:00.000Z');
    expect(catalog.kfsReferenceDate).toBe('2016-12-31');
    expect(catalog.mountains.map((mountain) => mountain.id)).toEqual(['kfs-111100101', 'kfs-421100101']);

    const [first] = catalog.mountains;

    expect(first).toEqual({
      id: 'kfs-111100101',
      name: '먼저산',
      elevation: 813,
      region: '서울',
      summit: {
        lat: Math.round((TRAIL_A[2]?.lat ?? 0) * 1e6) / 1e6,
        lng: Math.round((TRAIL_A[2]?.lng ?? 0) * 1e6) / 1e6,
      },
    });
    expect(first && 'nameEn' in first).toBe(false);
  });

  it('산 코드는 숫자 크기 순으로 정렬한다', async () => {
    const { catalog } = await buildCatalog({
      segments: [
        createKfsSegment('4111001010', [offsetPoint(0, 0), offsetPoint(10, 0)], '긴코드산'),
        createKfsSegment('421100101', [offsetPoint(0, 5000), offsetPoint(10, 5000)], '짧은코드산'),
      ],
      spots: [],
    });

    expect(catalog.mountains.map((mountain) => mountain.id)).toEqual(['kfs-421100101', 'kfs-4111001010']);
  });

  it('이름이 없거나 등산로 점이 없거나 지역을 모르면 버린다', async () => {
    const { catalog, stats } = await buildCatalog({
      segments: [
        createKfsSegment('111100101', TRAIL_A),
        createKfsSegment('991100101', TRAIL_A, '어느산'),
        createKfsSegment('111100103', TRAIL_A, '남는산'),
      ],
      spots: [createKfsSpot('111100102', offsetPoint(0, 0), { mountainName: '점만산', category: '정상' })],
    });

    expect(catalog.mountains.map((mountain) => mountain.name)).toEqual(['남는산']);
    expect(stats.droppedWithoutName).toBe(1);
    expect(stats.droppedWithoutTrail).toBe(1);
    expect(stats.droppedUnknownRegion).toBe(1);
  });

  it('이름은 구간에 없으면 지점에서 읽는다', async () => {
    const { catalog } = await buildCatalog({
      segments: [createKfsSegment('111100101', TRAIL_A)],
      spots: [createKfsSpot('111100101', offsetPoint(0, 0), { mountainName: '지점이름산' })],
    });

    expect(catalog.mountains.map((mountain) => mountain.name)).toEqual(['지점이름산']);
  });

  describe('정상 위치', () => {
    it('1. 이름이 같은 OSM 봉우리 (정규화 비교, 고도는 봉우리 ele)', async () => {
      const peakPoint = offsetPoint(2000, 2000);
      const elevation = createFakeElevation();
      const { catalog, stats } = await buildCatalog(
        {
          segments: [createKfsSegment('111100101', TRAIL_A, '북한산')],
          spots: [createKfsSpot('111100101', offsetPoint(500, 0), { category: '정상' })],
        },
        { peaks: [createPeak('node/1', '북한 산(백운대)', peakPoint, 836.4)], elevation },
      );

      expect(catalog.mountains[0]?.summit).toEqual({
        lat: Math.round(peakPoint.lat * 1e6) / 1e6,
        lng: Math.round(peakPoint.lng * 1e6) / 1e6,
      });
      expect(catalog.mountains[0]?.elevation).toBe(836);
      expect(stats.summitBySource[SummitSource.OSM_PEAK]).toBe(1);
      expect(elevation.calls).toHaveLength(0);
    });

    it('"<산 이름> 정상" 봉우리도 맞는다', async () => {
      const peakPoint = offsetPoint(100, 100);
      const { catalog } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '도봉산')], spots: [] },
        { peaks: [createPeak('node/1', '도봉산 정상', peakPoint, 740)] },
      );

      expect(catalog.mountains[0]?.elevation).toBe(740);
    });

    it('등산로 범위를 3 km 넓힌 상자 밖의 봉우리는 쓰지 않는다', async () => {
      const { stats } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '북한산')], spots: [] },
        { peaks: [createPeak('node/1', '북한산', offsetPoint(4200, 0), 836)] },
      );

      expect(stats.summitBySource[SummitSource.OSM_PEAK]).toBe(0);
      expect(stats.summitBySource[SummitSource.HIGHEST_VERTEX]).toBe(1);
    });

    it('봉우리 고도가 없으면 정상 위치의 DEM 고도', async () => {
      const peakPoint = offsetPoint(300, 300);
      const { catalog } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '북한산')], spots: [] },
        {
          peaks: [createPeak('node/1', '북한산', peakPoint)],
          elevation: createFakeElevation([[peakPoint, 777.4]]),
        },
      );

      expect(catalog.mountains[0]?.elevation).toBe(777);
    });

    it('봉우리가 여럿이면 고도가 있는 것 중 가장 높은 것', async () => {
      const low = offsetPoint(10, 10);
      const high = offsetPoint(2500, 2500);
      const { catalog } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '북한산')], spots: [] },
        {
          peaks: [
            createPeak('node/1', '북한산', low, 500),
            createPeak('node/2', '북한산', high, 836),
            createPeak('node/3', '북한산', offsetPoint(500, 250)),
          ],
        },
      );

      expect(catalog.mountains[0]?.elevation).toBe(836);
      expect(catalog.mountains[0]?.summit.lat).toBeCloseTo(high.lat, 6);
    });

    it('봉우리 고도가 모두 없으면 경계 상자 중심에 가장 가까운 것', async () => {
      // TRAIL_A 경계 상자 중심 = offsetPoint(500, 250)
      const near = offsetPoint(600, 250);
      const { catalog } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '북한산')], spots: [] },
        {
          peaks: [
            createPeak('node/1', '북한산', offsetPoint(2500, 2500)),
            createPeak('node/2', '북한산', near),
          ],
        },
      );

      expect(catalog.mountains[0]?.summit.lng).toBeCloseTo(near.lng, 6);
    });

    it('이름이 다른 봉우리는 쓰지 않는다', async () => {
      const { stats } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '북한산')], spots: [] },
        { peaks: [createPeak('node/1', '도봉산', offsetPoint(100, 100), 740)] },
      );

      expect(stats.summitBySource[SummitSource.OSM_PEAK]).toBe(0);
    });

    it('2. 봉우리가 없으면 산림청 정상 지점 중 DEM이 가장 높은 것', async () => {
      const spotLow = offsetPoint(100, 0);
      const spotHigh = offsetPoint(900, 400);
      const plain = offsetPoint(400, 200);
      const { catalog, stats } = await buildCatalog(
        {
          segments: [createKfsSegment('111100101', TRAIL_A, '수락산')],
          spots: [
            createKfsSpot('111100101', spotLow, { category: '정상' }),
            createKfsSpot('111100101', spotHigh, { details: ['쉼터', '수락산 정상'] }),
            createKfsSpot('111100101', plain, { category: '조망점' }),
          ],
        },
        {
          elevation: createFakeElevation([
            [spotLow, 500],
            [spotHigh, 637.6],
            [plain, 2000],
            [TRAIL_A[1] as GeoPoint, 3000],
          ]),
        },
      );

      expect(catalog.mountains[0]?.elevation).toBe(638);
      expect(catalog.mountains[0]?.summit.lng).toBeCloseTo(spotHigh.lng, 6);
      expect(stats.summitBySource[SummitSource.KFS_SPOT]).toBe(1);
    });

    it('3. 둘 다 없으면 등산로 점 중 DEM이 가장 높은 것', async () => {
      const { catalog, stats } = await buildCatalog(
        { segments: [createKfsSegment('111100101', TRAIL_A, '수락산')], spots: [] },
        { elevation: createFakeElevation([[TRAIL_A[1] as GeoPoint, 450.5]]) },
      );

      expect(catalog.mountains[0]?.elevation).toBe(451);
      expect(catalog.mountains[0]?.summit.lng).toBeCloseTo(TRAIL_A[1]?.lng ?? 0, 6);
      expect(stats.summitBySource[SummitSource.HIGHEST_VERTEX]).toBe(1);
    });
  });

  describe('겹침 정리', () => {
    const createCurated = (name: string, summit: GeoPoint): Mountain => ({
      id: 'curated',
      name,
      nameEn: 'Curated',
      elevation: 800,
      region: '서울',
      summit,
    });

    it('큐레이션 산과 이름이 같고 정상이 10 km 안이면 뺀다', async () => {
      const summit = TRAIL_A[2] as GeoPoint;
      const elevation = createFakeElevation([[summit, 900]]);
      const kfs = { segments: [createKfsSegment('111100101', TRAIL_A, '북한 산')], spots: [] };
      const near = await buildCatalog(kfs, {
        curated: [createCurated('북한산', offsetPoint(6500, 0, summit))],
        elevation,
      });
      const edge = await buildCatalog(kfs, {
        curated: [createCurated('북한산', offsetPoint(0, 9900, summit))],
        elevation,
      });
      const far = await buildCatalog(kfs, {
        curated: [createCurated('북한산', offsetPoint(11_000, 0, summit))],
        elevation,
      });
      const otherName = await buildCatalog(kfs, { curated: [createCurated('도봉산', summit)], elevation });

      expect(near.catalog.mountains).toHaveLength(0);
      expect(near.stats.droppedCuratedDuplicate).toBe(1);
      expect(edge.catalog.mountains).toHaveLength(0);
      expect(far.catalog.mountains).toHaveLength(1);
      expect(far.stats.droppedCuratedDuplicate).toBe(0);
      expect(otherName.catalog.mountains).toHaveLength(1);
    });

    it('산림청 산끼리 이름이 같고 정상이 1 km 안이면 산 코드가 작은 것만 남긴다', async () => {
      const elevation = createFakeElevation();
      const { catalog, stats } = await buildCatalog(
        {
          segments: [
            createKfsSegment('111100105', [offsetPoint(0, 0), offsetPoint(10, 0)], '같은산'),
            createKfsSegment('111100102', [offsetPoint(0, 900), offsetPoint(10, 900)], '같은 산'),
            createKfsSegment('111100109', [offsetPoint(0, 3000), offsetPoint(10, 3000)], '같은산'),
            createKfsSegment('111100107', [offsetPoint(0, 100), offsetPoint(10, 100)], '다른산'),
          ],
          spots: [],
        },
        { elevation },
      );

      expect(catalog.mountains.map((mountain) => mountain.id)).toEqual([
        'kfs-111100102',
        'kfs-111100107',
        'kfs-111100109',
      ]);
      expect(stats.droppedKfsDuplicate).toBe(1);
      expect(stats.mountains).toBe(3);
    });
  });

  it('JSON은 산 하나를 한 줄로 쓴다', async () => {
    const { catalog } = await buildCatalog({
      segments: [
        createKfsSegment('111100101', TRAIL_A, '가산'),
        createKfsSegment('111100102', [offsetPoint(0, 9000), offsetPoint(10, 9000)], '나산'),
      ],
      spots: [],
    });
    const json = formatMountainCatalogJson(catalog);
    const lines = json.trimEnd().split('\n');

    expect(JSON.parse(json)).toEqual(catalog);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      '{"version":1,"builtAt":"2026-12-04T00:00:00.000Z","kfsReferenceDate":"2016-12-31","mountains":[',
    );
    expect(lines[1]?.endsWith('},')).toBe(true);
    expect(lines[3]).toBe(']}');
    expect(JSON.parse(formatMountainCatalogJson({ ...catalog, mountains: [] }))).toEqual({
      ...catalog,
      mountains: [],
    });
  });
});

describe('산림청 묶음에서 산 이름 읽기', () => {
  const createEsriJson = (geometryType: string, features: unknown[]) =>
    strToU8(JSON.stringify({ geometryType, spatialReference: { wkid: 4326 }, features }));

  it('MNTN_NM(앞뒤 공백 제거)을 구간·지점에 담고, MNTN_CODE가 없으면 파일 이름 앞부분을 산 코드로 쓴다', () => {
    const inner = zipSync({
      'PMNTN_a.json': createEsriJson('esriGeometryPolyline', [
        {
          attributes: { MNTN_CODE: '111100101', MNTN_NM: ' 북한산 ', PMNTN_SN: 1 },
          geometry: {
            paths: [
              [
                [127, 37.6],
                [127.001, 37.6],
              ],
            ],
          },
        },
        {
          attributes: { MNTN_NM: ' ', PMNTN_SN: 2 },
          geometry: {
            paths: [
              [
                [127, 37.61],
                [127.001, 37.61],
              ],
            ],
          },
        },
      ]),
      'PMNTN_SPOT_a.json': createEsriJson('esriGeometryPoint', [
        {
          attributes: { MNTN_CODE: '111100101', MNTN_NM: '북한산', PMNTN_SPOT: 3, MANAGE_SP2: '정상' },
          geometry: { x: 127.002, y: 37.6 },
        },
      ]),
    });
    const data = readKfsArchive(zipSync({ 'mountain/111100101_geojson.zip': inner }));

    expect(data.segments.map((item) => [item.mountainCode, item.mountainName])).toEqual([
      ['111100101', '북한산'],
      ['111100101', undefined],
    ]);
    expect(data.segments[1] && 'mountainName' in data.segments[1]).toBe(false);
    expect(data.spots[0]?.mountainName).toBe('북한산');
  });
});
