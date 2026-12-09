import { OfflinePackTileKind } from '@mobile/model/OfflinePackTileKind';
import type { TileCoord } from './OfflinePackTiles';

/**
 * 오프라인 팩 저장 경로 (docs/MobileSpec.md 17.3). 앱 데이터 폴더 안 `offline-packs/` 아래만 쓴다.
 * 경로는 이 파일의 함수만 만든다 — 계획 id·폰트 이름 같은 바깥 값은 그대로 넣지 않고 검증·인코딩한다(경로 탈출 방지).
 *
 * offline-packs/<packKey>/manifest.json
 * offline-packs/<packKey>/base/<z>/<x>/<y>.pbf
 * offline-packs/<packKey>/dem/<z>/<x>/<y>.png
 * offline-packs/glyphs/<fontstack>/<range>.pbf   (팩끼리 공용)
 */
export const OFFLINE_PACK_ROOT = 'offline-packs';
/** 글리프 공용 폴더 이름 (packKey 형식과 겹치지 않는다) */
export const OFFLINE_PACK_GLYPH_DIRECTORY = 'glyphs';
export const OFFLINE_PACK_MANIFEST_FILE = 'manifest.json';

const PACK_KEY_PREFIX = 'plan-';
/** 계획 id 최대 길이 (InputValidator와 같은 64자) */
const MAX_PLAN_ID_LENGTH = 64;
/** packKey: "plan-" + 계획 id UTF-8 바이트의 소문자 16진수 */
const PACK_KEY_PATTERN = /^plan-(?:[0-9a-f]{2}){1,256}$/;
/** 글리프 범위 "0-255" */
const GLYPH_RANGE_PATTERN = /^(\d{1,5})-(\d{1,5})$/;
/** 폰트 스택 이름을 폴더 이름으로 바꿀 때 허용하는 글자 (나머지는 `_`) */
const UNSAFE_FONT_CHARACTER = /[^A-Za-z0-9]/g;
/** 받는 타일 줌 상한 (이보다 큰 줌은 경로로 만들지 않는다) */
const MAX_TILE_ZOOM = 22;

const TILE_EXTENSIONS: Record<OfflinePackTileKind, string> = {
  [OfflinePackTileKind.BASE]: 'pbf',
  [OfflinePackTileKind.DEM]: 'png',
};

/** 문자열 → UTF-8 바이트 16진수 */
const toHex = (text: string): string =>
  Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * 계획 id → 팩 폴더 이름. id를 경로에 그대로 넣지 않고 UTF-8 16진수로 바꾼다 (`/`·`..`·NUL이 들어갈 수 없다).
 * 빈 id·64자 넘는 id·문자열이 아닌 값은 null
 */
export const toPackKey = (planId: unknown): string | null => {
  if (typeof planId !== 'string' || planId.length === 0 || planId.length > MAX_PLAN_ID_LENGTH) {
    return null;
  }

  return `${PACK_KEY_PREFIX}${toHex(planId)}`;
};

/** 폴더 목록에서 읽은 이름이 이 코드가 만든 팩 폴더 이름인지 */
export const isPackKey = (value: unknown): value is string =>
  typeof value === 'string' && PACK_KEY_PATTERN.test(value);

const assertPackKey = (packKey: string): void => {
  if (!isPackKey(packKey)) {
    throw new Error('오프라인 팩 이름이 올바르지 않습니다.');
  }
};

/** 줌·x·y가 그 줌의 타일 범위 안 정수인지 */
export const isValidTileCoord = ({ z, x, y }: TileCoord): boolean => {
  if (![z, x, y].every(Number.isSafeInteger) || z < 0 || z > MAX_TILE_ZOOM) {
    return false;
  }

  const count = 2 ** z;

  return x >= 0 && x < count && y >= 0 && y < count;
};

export const buildPackDirectory = (packKey: string): string => {
  assertPackKey(packKey);

  return `${OFFLINE_PACK_ROOT}/${packKey}`;
};

export const buildManifestPath = (packKey: string): string =>
  `${buildPackDirectory(packKey)}/${OFFLINE_PACK_MANIFEST_FILE}`;

/** 타일 파일 경로. 잘못된 팩 이름·좌표면 오류 */
export const buildTilePath = (packKey: string, kind: OfflinePackTileKind, tile: TileCoord): string => {
  if (!isValidTileCoord(tile)) {
    throw new Error('타일 좌표가 올바르지 않습니다.');
  }

  return `${buildPackDirectory(packKey)}/${kind}/${tile.z}/${tile.x}/${tile.y}.${TILE_EXTENSIONS[kind]}`;
};

/** 폰트 스택 이름 → 폴더 이름 ("Noto Sans Regular" → "Noto_Sans_Regular") */
export const toFontDirectoryName = (fontStack: string): string =>
  fontStack.replace(UNSAFE_FONT_CHARACTER, '_');

/** 글리프 범위 "0-255"가 올바른 형식(256 단위 범위)인지 */
export const isValidGlyphRange = (range: string): boolean => {
  const match = GLYPH_RANGE_PATTERN.exec(range);

  if (match === null) {
    return false;
  }

  const start = Number(match[1]);
  const end = Number(match[2]);

  return start % 256 === 0 && end === start + 255 && end <= 65_535;
};

/**
 * 공용 글리프 파일 경로. 허용한 폰트 스택(allowedFontStacks)·올바른 범위만 — 아니면 null
 */
export const buildGlyphPath = (
  fontStack: string,
  range: string,
  allowedFontStacks: readonly string[],
): string | null => {
  if (!allowedFontStacks.includes(fontStack) || !isValidGlyphRange(range)) {
    return null;
  }

  return `${OFFLINE_PACK_ROOT}/${OFFLINE_PACK_GLYPH_DIRECTORY}/${toFontDirectoryName(fontStack)}/${range}.pbf`;
};

/**
 * 저장소 어댑터가 쓰기·읽기·지우기 전에 한 번 더 확인하는 경로 규칙: `offline-packs`로 시작하고,
 * 칸마다 영문·숫자·`_`·`-`·`.`만(단 `.`·`..` 칸, 빈 칸 없음), 절대 경로·역슬래시 없음
 */
export const isSafeOfflinePackPath = (path: string): boolean => {
  if (path.length === 0 || path.length > 512) {
    return false;
  }

  const segments = path.split('/');

  if (segments[0] !== OFFLINE_PACK_ROOT) {
    return false;
  }

  return segments.every(
    (segment) =>
      segment.length > 0 && segment !== '.' && segment !== '..' && /^[A-Za-z0-9_.-]+$/.test(segment),
  );
};
