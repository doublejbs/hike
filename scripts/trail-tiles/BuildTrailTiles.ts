/**
 * 국내 등산로 정적 타일 생성 (F17, 개발용)
 * npm run trail-tiles -- --osm <pbf 경로> --kfs <mountain.zip 경로> --out data/trail-tiles
 */
import { existsSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { TRAIL_TILE_VERSION } from '../../src/shared/domain/trailtile/TrailTileFormat';
import { mergeKfsIntoOsm } from './KfsMerge';
import { readKfsArchive } from './KfsReader';
import { readOsmTrailNetwork } from './OsmReader';
import { buildTrailTiles } from './TrailTileBuilder';

const USAGE =
  '사용법: npm run trail-tiles -- --osm <pbf 경로> --kfs <mountain.zip 경로> --out <출력 디렉터리 (예: data/trail-tiles)>';
const MANIFEST_FILE_NAME = 'manifest.json';
const JSON_EXTENSION = '.json';
const BYTES_PER_MEGABYTE = 1024 * 1024;

interface BuildOptions {
  osmPath: string;
  kfsPath: string;
  outDir: string;
}

class UsageError extends Error {}

const readOptions = (): BuildOptions => {
  let values: { osm?: string; kfs?: string; out?: string };

  try {
    ({ values } = parseArgs({
      args: process.argv.slice(2),
      options: { osm: { type: 'string' }, kfs: { type: 'string' }, out: { type: 'string' } },
      strict: true,
      allowPositionals: false,
    }));
  } catch {
    throw new UsageError('알 수 없는 인자가 있습니다.');
  }

  const { osm, kfs, out } = values;

  if (!osm || !kfs || !out) {
    throw new UsageError('--osm, --kfs, --out을 모두 지정해 주세요.');
  }

  for (const [label, path] of [
    ['OSM pbf', osm],
    ['산림청 묶음', kfs],
  ] as const) {
    if (!existsSync(path) || !statSync(path).isFile()) {
      throw new UsageError(`${label} 파일을 찾을 수 없습니다: ${path}`);
    }
  }

  return { osmPath: resolve(osm), kfsPath: resolve(kfs), outDir: resolve(out) };
};

const formatMegabytes = (bytes: number): string => `${(bytes / BYTES_PER_MEGABYTE).toFixed(1)} MB`;

/** `<out>/v1/` 안의 이전 .json을 지운다 (다른 파일은 두지 않지만 건드리지도 않는다) */
const clearTileDirectory = async (tileDir: string): Promise<void> => {
  await mkdir(tileDir, { recursive: true });

  for (const name of await readdir(tileDir)) {
    if (name.endsWith(JSON_EXTENSION)) {
      await rm(join(tileDir, name));
    }
  }
};

const run = async (): Promise<void> => {
  const { osmPath, kfsPath, outDir } = readOptions();
  const tileDir = join(outDir, `v${TRAIL_TILE_VERSION}`);

  console.log(`OSM 추출본 읽는 중: ${osmPath}`);

  const osm = await readOsmTrailNetwork(osmPath);

  console.log(`산림청 묶음 읽는 중: ${kfsPath}`);

  const kfs = readKfsArchive(new Uint8Array(await readFile(kfsPath)));

  console.log('산림청 구간·지점 합치는 중');

  const merged = mergeKfsIntoOsm({ osm, kfs });

  console.log('칸으로 나누는 중');

  const { manifest, tiles } = buildTrailTiles({
    trails: merged.trails,
    pois: merged.pois,
    builtAt: new Date().toISOString(),
    osmTimestamp: osm.timestamp,
  });

  await clearTileDirectory(tileDir);

  let totalBytes = 0;
  let largest = { key: '', bytes: 0 };

  for (const [key, tile] of tiles) {
    const json = JSON.stringify(tile);
    const bytes = Buffer.byteLength(json);

    await writeFile(join(tileDir, `${key}${JSON_EXTENSION}`), json);
    totalBytes += bytes;

    if (bytes > largest.bytes) {
      largest = { key, bytes };
    }
  }

  const manifestJson = JSON.stringify(manifest);

  await writeFile(join(tileDir, MANIFEST_FILE_NAME), manifestJson);
  totalBytes += Buffer.byteLength(manifestJson);

  console.log(`완료: ${tileDir}`);
  console.log(`  칸 ${tiles.size}개`);
  console.log(`  등산로 OSM ${osm.trails.length}개 · 산림청 ${merged.trails.length - osm.trails.length}개`);
  console.log(`  POI OSM ${osm.pois.length}개 · 산림청 ${merged.pois.length - osm.pois.length}개`);
  console.log(`  전체 크기 ${formatMegabytes(totalBytes)}`);
  console.log(`  가장 큰 칸 ${largest.key || '-'} (${formatMegabytes(largest.bytes)})`);
  console.log(`  OSM 노드에 잇지 못한 산림청 조각 끝점 ${merged.stats.unsnappedEndpoints}개`);
  console.log(`  OSM 복제 시각 ${osm.timestamp ?? '알 수 없음'}`);
};

try {
  await run();
} catch (error) {
  if (error instanceof UsageError) {
    console.error(error.message);
    console.error(USAGE);
  } else {
    console.error('등산로 타일 생성에 실패했습니다.', error);
  }

  process.exitCode = 1;
}
