/**
 * 국내 산 목록 생성 (F18, 개발용)
 * npm run mountain-catalog -- --kfs <mountain.zip> --tiles data/trail-tiles/v1 --dem-cache data/dem-cache --out src/shared/data/KfsMountainCatalog.json
 */
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CURATED_MOUNTAINS } from '../../src/shared/data/CuratedMountains';
import { isMountainCatalog } from '../../src/shared/domain/mountain/MountainCatalog';
import { decodeTrailTile } from '../../src/shared/domain/trailtile/TrailTileFormat';
import { isTrailTileManifest } from '../../src/shared/domain/trailtile/TrailTileManifest';
import type { Poi } from '../../src/shared/model/Poi';
import { PoiKind } from '../../src/shared/model/PoiKind';
import { readKfsArchive } from '../trail-tiles/KfsReader';
import { createCachedDemTileSource } from './CachedDemTileSource';
import { createDemSampler } from './DemSampler';
import { buildMountainCatalog, formatMountainCatalogJson } from './MountainCatalogBuilder';
import { SummitSource } from './SummitSource';

const USAGE =
  '사용법: npm run mountain-catalog -- --kfs <mountain.zip 경로> --tiles <등산로 타일 폴더 (예: data/trail-tiles/v1)> --dem-cache <DEM 캐시 폴더 (예: data/dem-cache)> --out <출력 JSON (예: src/shared/data/KfsMountainCatalog.json)>';
const MANIFEST_FILE_NAME = 'manifest.json';
const JSON_EXTENSION = '.json';

interface BuildOptions {
  kfsPath: string;
  tileDir: string;
  demCacheDir: string;
  outPath: string;
}

class UsageError extends Error {}

const readOptions = (): BuildOptions => {
  let values: { kfs?: string; tiles?: string; 'dem-cache'?: string; out?: string };

  try {
    ({ values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        kfs: { type: 'string' },
        tiles: { type: 'string' },
        'dem-cache': { type: 'string' },
        out: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch {
    throw new UsageError('알 수 없는 인자가 있습니다.');
  }

  const { kfs, tiles, out } = values;
  const demCache = values['dem-cache'];

  if (!kfs || !tiles || !demCache || !out) {
    throw new UsageError('--kfs, --tiles, --dem-cache, --out을 모두 지정해 주세요.');
  }

  if (!existsSync(kfs) || !statSync(kfs).isFile()) {
    throw new UsageError(`산림청 묶음 파일을 찾을 수 없습니다: ${kfs}`);
  }

  if (!existsSync(join(tiles, MANIFEST_FILE_NAME))) {
    throw new UsageError(`등산로 타일 매니페스트를 찾을 수 없습니다: ${join(tiles, MANIFEST_FILE_NAME)}`);
  }

  return {
    kfsPath: resolve(kfs),
    tileDir: resolve(tiles),
    demCacheDir: resolve(demCache),
    outPath: resolve(out),
  };
};

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, 'utf-8')) as unknown;

/** 등산로 타일 전체에서 이름 있는 봉우리 POI를 모은다 */
const readTilePeaks = async (tileDir: string): Promise<Poi[]> => {
  const manifest = await readJson(join(tileDir, MANIFEST_FILE_NAME));

  if (!isTrailTileManifest(manifest)) {
    throw new Error(`등산로 타일 매니페스트 형식이 올바르지 않습니다: ${tileDir}`);
  }

  const peaks: Poi[] = [];

  for (const cell of manifest.cells) {
    const { pois } = decodeTrailTile(await readJson(join(tileDir, `${cell}${JSON_EXTENSION}`)));

    peaks.push(...pois.filter((poi) => poi.kind === PoiKind.PEAK && poi.name !== undefined));
  }

  return peaks;
};

const run = async (): Promise<void> => {
  const { kfsPath, tileDir, demCacheDir, outPath } = readOptions();

  console.log(`산림청 묶음 읽는 중: ${kfsPath}`);

  const kfs = readKfsArchive(new Uint8Array(await readFile(kfsPath)));

  console.log(`등산로 타일 봉우리 읽는 중: ${tileDir}`);

  const peaks = await readTilePeaks(tileDir);

  console.log(`  이름 있는 봉우리 ${peaks.length}개`);
  console.log('정상 위치·고도 정하는 중 (DEM 타일을 받을 수 있음)');

  const tileSource = createCachedDemTileSource({ cacheDir: demCacheDir });
  const sampler = createDemSampler({ loadTile: tileSource.loadTile });
  const { catalog, stats } = await buildMountainCatalog({
    kfs,
    peaks,
    curated: CURATED_MOUNTAINS,
    builtAt: new Date().toISOString(),
    sampleElevations: sampler.sampleElevations,
  });

  if (!isMountainCatalog(catalog)) {
    throw new Error('만든 산 목록이 앱의 형식 검사(isMountainCatalog)를 통과하지 못해 쓰지 않았습니다.');
  }

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, formatMountainCatalogJson(catalog));

  console.log(`완료: ${outPath}`);
  console.log(`  산 ${stats.mountains}개 (산림청 산 코드 ${stats.kfsMountains}개 중)`);
  console.log(
    `  정상 결정: OSM 봉우리 ${stats.summitBySource[SummitSource.OSM_PEAK]}개 · 산림청 정상 지점 ${stats.summitBySource[SummitSource.KFS_SPOT]}개 · 최고 꼭짓점 ${stats.summitBySource[SummitSource.HIGHEST_VERTEX]}개`,
  );
  console.log(`  큐레이션과 겹쳐 뺀 산 ${stats.droppedCuratedDuplicate}개`);
  console.log(`  산림청끼리 겹쳐 뺀 산 ${stats.droppedKfsDuplicate}개`);
  console.log(
    `  버린 산: 이름 없음 ${stats.droppedWithoutName}개 · 등산로 점 없음 ${stats.droppedWithoutTrail}개 · 지역 모름 ${stats.droppedUnknownRegion}개 · 정상 못 정함 ${stats.droppedWithoutSummit}개`,
  );
  console.log(`  받은 DEM 타일 ${tileSource.countFetchedTiles()}개`);
};

try {
  await run();
} catch (error) {
  if (error instanceof UsageError) {
    console.error(error.message);
    console.error(USAGE);
  } else {
    console.error('산 목록 생성에 실패했습니다.', error);
  }

  process.exitCode = 1;
}
