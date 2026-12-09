import type { AddProtocolAction, RequestParameters } from 'maplibre-gl';
import { OfflinePackRequestType } from '@mobile/model/OfflinePackRequestType';
import { OfflinePackTileKind } from '@mobile/model/OfflinePackTileKind';
import type { OfflinePackStoragePort } from '@mobile/port/OfflinePackStoragePort';
import { buildGlyphPath, buildTilePath, isValidTileCoord } from '@mobile/util/OfflinePackPaths';
import {
  OFFLINE_GLYPH_FONT_STACKS,
  buildDemTileUrl,
  buildGlyphUrl,
  fillTileTemplate,
  isAllowedOfflinePackUrl,
} from '@mobile/util/OfflinePackSources';
import type { TileCoord } from '@mobile/util/OfflinePackTiles';
import { toOfflineTileIndexKey } from '@mobile/util/OfflinePackIndex';
import type { OfflinePackFetch } from './OfflinePackDownloader';

/** 모바일 지도 스타일이 쓰는 로컬 우선 프로토콜 이름 (docs/MobileSpec.md 17.5) */
export const OFFLINE_PACK_PROTOCOL = 'trailpack';
const PROTOCOL_PREFIX = `${OFFLINE_PACK_PROTOCOL}://`;
const GLYPH_SEGMENT = 'glyphs';

/** 모바일 스타일의 기본 지도 벡터 타일 주소 */
export const OFFLINE_BASE_TILE_URL = `${PROTOCOL_PREFIX}${OfflinePackTileKind.BASE}/{z}/{x}/{y}`;
/** 모바일 스타일의 DEM 타일 주소 (음영기복·지형 둘 다) */
export const OFFLINE_DEM_TILE_URL = `${PROTOCOL_PREFIX}${OfflinePackTileKind.DEM}/{z}/{x}/{y}`;
/** 모바일 스타일의 글리프 주소 */
export const OFFLINE_GLYPHS_URL = `${PROTOCOL_PREFIX}${GLYPH_SEGMENT}/{fontstack}/{range}`;

/** 프로토콜 주소를 읽은 결과 */
export type OfflinePackRequest =
  | { type: OfflinePackRequestType.TILE; kind: OfflinePackTileKind; tile: TileCoord }
  | { type: OfflinePackRequestType.GLYPH; fontStack: string; range: string };

const TILE_KINDS = new Set<string>(Object.values(OfflinePackTileKind));
const INTEGER_PATTERN = /^\d{1,7}$/;

const safeDecode = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

/** `trailpack://base/14/13968/6346` 같은 주소를 읽는다. 형식이 틀리면 null */
export const parseOfflinePackUrl = (url: string): OfflinePackRequest | null => {
  if (!url.startsWith(PROTOCOL_PREFIX)) {
    return null;
  }

  const segments = url.slice(PROTOCOL_PREFIX.length).split('/');
  const [head] = segments;

  if (head === GLYPH_SEGMENT && segments.length === 3) {
    const fontStack = safeDecode(segments[1] ?? '');
    const range = safeDecode(segments[2] ?? '');

    return fontStack === null || range === null
      ? null
      : { type: OfflinePackRequestType.GLYPH, fontStack, range };
  }

  if (head === undefined || !TILE_KINDS.has(head) || segments.length !== 4) {
    return null;
  }

  const numbers = segments.slice(1);

  if (!numbers.every((value) => INTEGER_PATTERN.test(value))) {
    return null;
  }

  const [z, x, y] = numbers.map(Number) as [number, number, number];
  const tile = { z, x, y };

  return isValidTileCoord(tile)
    ? { type: OfflinePackRequestType.TILE, kind: head as OfflinePackTileKind, tile }
    : null;
};

export interface OfflinePackProtocolDependencies {
  storage: OfflinePackStoragePort;
  fetch: OfflinePackFetch;
  /** 지금 온라인인지 (실제 앱: navigator.onLine) */
  isOnline: () => boolean;
  /** "종류/z/x/y" → 그 타일을 가진 완료된 팩 (앱 시작·팩 변경 때 만든 메모리 색인) */
  getTileIndex: () => ReadonlyMap<string, string>;
  /** OpenFreeMap 벡터 타일 주소 템플릿 (TileJSON에서 한 번 받아 메모리에 둔다) */
  getBaseTileTemplate: (signal: AbortSignal) => Promise<string>;
}

/** 오프라인이고 저장한 파일도 없을 때 */
export const OFFLINE_RESOURCE_MISSING_MESSAGE = '오프라인이라 지도 자료를 불러올 수 없습니다.';

/** 0바이트 = 빈 벡터 타일 (오프라인이고 저장한 타일이 없을 때 — 지도 오류 대신 빈 칸). 워커로 넘기며 분리될 수 있어 매번 새로 만든다 */
const createEmptyTile = (): ArrayBuffer => new ArrayBuffer(0);
const SKIPPABLE_STATUSES = new Set([204, 404]);

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

/**
 * MapLibre addProtocol 처리기 (docs/MobileSpec.md 17.5) — 로컬 우선:
 * 1. 저장한 파일이 있으면(타일은 메모리 색인으로 어느 팩에 있는지 찾는다, 글리프는 공용 폴더) 그것을 돌려준다.
 * 2. 없으면 온라인일 때 원래 주소로 받아 돌려준다 (기본 지도 404·204는 빈 타일).
 * 3. 오프라인이고 파일도 없으면 기본 지도는 빈 타일, DEM·글리프는 오류.
 * 원래 주소는 허용한 고정 호스트만, 쿠키·인증 정보 없이 부른다.
 */
export const createOfflinePackProtocolHandler = ({
  storage,
  fetch,
  isOnline,
  getTileIndex,
  getBaseTileTemplate,
}: OfflinePackProtocolDependencies): AddProtocolAction => {
  const readLocal = async (request: OfflinePackRequest): Promise<Uint8Array | null> => {
    if (request.type === OfflinePackRequestType.GLYPH) {
      const path = buildGlyphPath(request.fontStack, request.range, OFFLINE_GLYPH_FONT_STACKS);

      return path === null ? null : storage.readBytes(path).catch(() => null);
    }

    const packKey = getTileIndex().get(toOfflineTileIndexKey(request.kind, request.tile));

    if (packKey === undefined) {
      return null;
    }

    return storage.readBytes(buildTilePath(packKey, request.kind, request.tile)).catch(() => null);
  };

  const resolveRemoteUrl = async (request: OfflinePackRequest, signal: AbortSignal): Promise<string> => {
    if (request.type === OfflinePackRequestType.GLYPH) {
      return buildGlyphUrl(request.fontStack, request.range);
    }

    if (request.kind === OfflinePackTileKind.DEM) {
      return buildDemTileUrl(request.tile);
    }

    return fillTileTemplate(await getBaseTileTemplate(signal), request.tile);
  };

  const fetchRemote = async (request: OfflinePackRequest, signal: AbortSignal): Promise<ArrayBuffer> => {
    const url = await resolveRemoteUrl(request, signal);

    if (!isAllowedOfflinePackUrl(url)) {
      throw new Error('허용하지 않은 지도 주소입니다.');
    }

    const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
    const isBaseTile =
      request.type === OfflinePackRequestType.TILE && request.kind === OfflinePackTileKind.BASE;

    if (isBaseTile && SKIPPABLE_STATUSES.has(response.status)) {
      return createEmptyTile();
    }

    if (!response.ok) {
      throw new Error(`지도 자료를 받지 못했습니다 (${response.status}).`);
    }

    return response.arrayBuffer();
  };

  return async (params: RequestParameters, abortController: AbortController) => {
    const request = parseOfflinePackUrl(params.url);

    // 글리프는 스타일이 쓰는 폰트 스택·올바른 범위만 (로컬·원래 주소 모두)
    const isUnknownGlyph =
      request?.type === OfflinePackRequestType.GLYPH &&
      buildGlyphPath(request.fontStack, request.range, OFFLINE_GLYPH_FONT_STACKS) === null;

    if (request === null || isUnknownGlyph) {
      throw new Error('지도 주소 형식이 올바르지 않습니다.');
    }

    const local = await readLocal(request);

    if (local !== null) {
      return { data: toArrayBuffer(local) };
    }

    if (!isOnline()) {
      if (request.type === OfflinePackRequestType.TILE && request.kind === OfflinePackTileKind.BASE) {
        return { data: createEmptyTile() };
      }

      throw new Error(OFFLINE_RESOURCE_MISSING_MESSAGE);
    }

    return { data: await fetchRemote(request, abortController.signal) };
  };
};
