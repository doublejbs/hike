import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isTrailTileManifest } from '../../src/shared/domain/trailtile/TrailTileManifest';

const MANIFEST_FILE_NAME = 'manifest.json';
const JSON_EXTENSION = '.json';
/** 빠진 칸 키를 이만큼까지만 적고 나머지는 개수로 줄인다 */
const MAX_LISTED_MISSING_CELLS = 20;

const readManifestJson = async (dir: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(join(dir, MANIFEST_FILE_NAME), 'utf8')) as unknown;
  } catch {
    return undefined;
  }
};

const readFileNames = async (dir: string): Promise<Set<string>> => {
  try {
    return new Set(await readdir(dir));
  } catch {
    return new Set();
  }
};

const formatMissingCells = (missing: string[]): string => {
  const listed = missing.slice(0, MAX_LISTED_MISSING_CELLS).join(', ');
  const rest = missing.length - MAX_LISTED_MISSING_CELLS;

  return rest > 0 ? `${listed} 외 ${rest}개` : listed;
};

/**
 * 배포할 타일 폴더(`…/trail-tiles/v1/`)의 문제 목록 (F17). 비어 있으면 배포해도 된다.
 * 매니페스트가 없거나 형식이 틀리면 문제 하나, 매니페스트의 칸 파일이 빠졌으면 빠진 칸을 모두 담은 문제 하나
 */
export const listTrailTileProblems = async (dir: string): Promise<string[]> => {
  const manifest = await readManifestJson(dir);

  if (!isTrailTileManifest(manifest)) {
    return [`${MANIFEST_FILE_NAME}이 없거나 형식이 틀립니다: ${join(dir, MANIFEST_FILE_NAME)}`];
  }

  const fileNames = await readFileNames(dir);
  const missing = manifest.cells.filter((cell) => !fileNames.has(`${cell}${JSON_EXTENSION}`));

  if (missing.length > 0) {
    return [`매니페스트의 칸 파일 ${missing.length}개가 없습니다: ${formatMissingCells(missing)}`];
  }

  return [];
};
