/**
 * 동서트레일 구간 데이터 생성 (F19, 개발용)
 * npm run east-west-trail -- --gpx <노선도 .gpx 또는 ewt_gpx.zip> --out src/shared/data/EastWestTrail.json
 */
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isEastWestTrailData } from '../../src/shared/domain/eastwesttrail/EastWestTrail';
import {
  buildEastWestTrail,
  formatEastWestTrailJson,
  formatEastWestTrailReport,
} from './EastWestTrailBuilder';
import { extractGpxFromZip, readGpxSegments } from './EastWestTrailGpxReader';
import { EAST_WEST_TRAIL_GROUPS, EAST_WEST_TRAIL_SECTIONS } from './EastWestTrailSections';

const USAGE =
  '사용법: npm run east-west-trail -- --gpx <노선도 .gpx 또는 ewt_gpx.zip> --out <출력 JSON (예: src/shared/data/EastWestTrail.json)>';
const ZIP_EXTENSION = '.zip';
const BYTES_PER_KB = 1024;

interface BuildOptions {
  gpxPath: string;
  outPath: string;
}

class UsageError extends Error {}

const readOptions = (): BuildOptions => {
  let values: { gpx?: string; out?: string };

  try {
    ({ values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        gpx: { type: 'string' },
        out: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch {
    throw new UsageError('알 수 없는 인자가 있습니다.');
  }

  const { gpx, out } = values;

  if (!gpx || !out) {
    throw new UsageError('--gpx, --out을 모두 지정해 주세요.');
  }

  if (!existsSync(gpx) || !statSync(gpx).isFile()) {
    throw new UsageError(`노선도 파일을 찾을 수 없습니다: ${gpx}`);
  }

  return { gpxPath: resolve(gpx), outPath: resolve(out) };
};

const readGpxText = async (path: string): Promise<string> => {
  const bytes = new Uint8Array(await readFile(path));

  if (extname(path).toLowerCase() === ZIP_EXTENSION) {
    return extractGpxFromZip(bytes);
  }

  return new TextDecoder().decode(bytes);
};

const run = async (): Promise<void> => {
  const { gpxPath, outPath } = readOptions();

  console.log(`노선도 읽는 중: ${gpxPath}`);

  const segments = readGpxSegments(await readGpxText(gpxPath));
  const pointCount = segments.reduce((sum, segment) => sum + segment.length, 0);

  console.log(`  조각 ${segments.length}개 · 점 ${pointCount}개`);

  const { data, report, warnings } = buildEastWestTrail({
    segments,
    sections: EAST_WEST_TRAIL_SECTIONS,
    groups: EAST_WEST_TRAIL_GROUPS,
    builtAt: new Date().toISOString(),
  });

  console.log('');

  for (const line of formatEastWestTrailReport(report)) {
    console.log(line);
  }

  console.log('');

  for (const warning of warnings) {
    console.warn(`경고: ${warning}`);
  }

  if (!isEastWestTrailData(data)) {
    throw new Error(
      '만든 동서트레일 데이터가 앱의 형식 검사(isEastWestTrailData)를 통과하지 못해 쓰지 않았습니다.',
    );
  }

  const json = formatEastWestTrailJson(data);

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, json);

  const pathPoints = data.sections.reduce((sum, section) => sum + section.path.length, 0);

  console.log(`완료: ${outPath}`);
  console.log(
    `  구간 ${data.sections.length}개 · 점 ${pathPoints}개 · ${(Buffer.byteLength(json) / BYTES_PER_KB).toFixed(1)} KB`,
  );
};

try {
  await run();
} catch (error) {
  if (error instanceof UsageError) {
    console.error(error.message);
    console.error(USAGE);
  } else {
    console.error('동서트레일 데이터 생성에 실패했습니다.', error);
  }

  process.exitCode = 1;
}
