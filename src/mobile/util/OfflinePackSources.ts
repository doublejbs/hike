import { BASE_MAP_TILES_URL } from '@renderer/map/BaseMapLayers';
import { GLYPHS_URL, LABEL_FONT, TERRARIUM_TILES } from '@renderer/map/MapStyle';
import type { TileCoord } from './OfflinePackTiles';

/**
 * 오프라인 팩이 요청하는 원래 주소 (docs/MobileSpec.md 17.2·17.4). 코드에 있는 고정 호스트만 허용한다:
 * OpenFreeMap(TileJSON·벡터 타일), AWS Terrain Tiles(Terrarium DEM), MapLibre 데모 글리프.
 */
export const BASE_MAP_TILE_URL_PREFIX = 'https://tiles.openfreemap.org/';
export const DEM_TILE_URL_PREFIX = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
export const GLYPH_URL_PREFIX = 'https://demotiles.maplibre.org/font/';
/** 기본 지도 TileJSON (버전이 박힌 타일 주소 템플릿을 알려 준다 — 매번 여기서 읽는다) */
export const BASE_MAP_TILEJSON_URL = BASE_MAP_TILES_URL;

const ALLOWED_URL_PREFIXES = [BASE_MAP_TILE_URL_PREFIX, DEM_TILE_URL_PREFIX, GLYPH_URL_PREFIX];

/** 스타일이 쓰는 폰트 스택 (MapLibre는 폰트 목록을 `,`로 이어 {fontstack}에 넣는다) */
export const OFFLINE_GLYPH_FONT_STACKS: readonly string[] = [LABEL_FONT.join(',')];
/** 받는 글리프 범위 (라틴 기본 — 한글은 로컬 폰트로 그리므로 받지 않는다) */
export const OFFLINE_GLYPH_RANGES: readonly string[] = ['0-255'];

const TILE_PLACEHOLDERS = ['{z}', '{x}', '{y}'];

/**
 * 오프라인 팩 요청 주소로 허용하는지: https, 사용자 정보·포트·쿼리·해시 없음, 경로에 `..` 없음,
 * 그리고 허용한 접두사(호스트 + 경로) 중 하나로 시작
 */
export const isAllowedOfflinePackUrl = (value: string): boolean => {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.pathname.split('/').some((segment) => segment === '..' || segment === '.')
  ) {
    return false;
  }

  const normalized = `${url.origin}${url.pathname}`;

  return ALLOWED_URL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
};

/** 템플릿의 {z}·{x}·{y}를 채운다 */
export const fillTileTemplate = (template: string, { z, x, y }: TileCoord): string =>
  template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

/**
 * OpenFreeMap TileJSON에서 벡터 타일 주소 템플릿(tiles[0])을 꺼낸다.
 * `https://tiles.openfreemap.org/`로 시작하고 {z}·{x}·{y}가 모두 있으며, 채운 주소가 허용 규칙을 통과해야 한다. 아니면 null
 */
export const readBaseTileTemplate = (tileJson: unknown): string | null => {
  if (typeof tileJson !== 'object' || tileJson === null || !('tiles' in tileJson)) {
    return null;
  }

  const { tiles } = tileJson;
  const template: unknown = Array.isArray(tiles) ? tiles[0] : null;

  if (
    typeof template !== 'string' ||
    !template.startsWith(BASE_MAP_TILE_URL_PREFIX) ||
    !TILE_PLACEHOLDERS.every((placeholder) => template.includes(placeholder))
  ) {
    return null;
  }

  return isAllowedOfflinePackUrl(fillTileTemplate(template, { z: 0, x: 0, y: 0 })) ? template : null;
};

/** DEM 타일 원래 주소 (MapStyle의 Terrarium 템플릿) */
export const buildDemTileUrl = (tile: TileCoord): string => fillTileTemplate(TERRARIUM_TILES, tile);

/** 글리프 원래 주소 (폰트 스택은 주소용으로 인코딩한다) */
export const buildGlyphUrl = (fontStack: string, range: string): string =>
  GLYPHS_URL.replace('{fontstack}', encodeURIComponent(fontStack)).replace('{range}', range);
