import { describe, expect, it } from 'vitest';
import type { RequestParameters } from 'maplibre-gl';
import { OfflinePackRequestType } from '@mobile/model/OfflinePackRequestType';
import { OfflinePackTileKind } from '@mobile/model/OfflinePackTileKind';
import type { OfflinePackFetch } from '@mobile/offline/OfflinePackDownloader';
import {
  OFFLINE_BASE_TILE_URL,
  OFFLINE_DEM_TILE_URL,
  OFFLINE_GLYPHS_URL,
  OFFLINE_RESOURCE_MISSING_MESSAGE,
  createOfflinePackProtocolHandler,
  parseOfflinePackUrl,
} from '@mobile/offline/OfflinePackProtocol';
import { buildGlyphPath, buildTilePath } from '@mobile/util/OfflinePackPaths';
import { BASE_TEMPLATE, createMemoryPackStorage } from './OfflinePackFakes';

const PACK_KEY = 'plan-706c616e2d31';
const TILE = { z: 14, x: 13970, y: 6340 };

const createHarness = ({ isOnline = true, status = 200 }: { isOnline?: boolean; status?: number } = {}) => {
  const storage = createMemoryPackStorage();
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const index = new Map<string, string>();
  let templateRequests = 0;
  const fetch: OfflinePackFetch = async (url, init) => {
    calls.push({ url, init });

    return new Response(status === 204 ? null : new TextEncoder().encode(`remote:${url}`), { status });
  };
  const handler = createOfflinePackProtocolHandler({
    storage: storage.port,
    fetch,
    isOnline: () => isOnline,
    getTileIndex: () => index,
    getBaseTileTemplate: async () => {
      templateRequests += 1;

      return BASE_TEMPLATE;
    },
  });
  const request = (url: string) => handler({ url } as RequestParameters, new AbortController());

  return { storage, calls, index, handler, request, getTemplateRequests: () => templateRequests };
};

const decode = (data: unknown): string => new TextDecoder().decode(new Uint8Array(data as ArrayBuffer));

describe('오프라인 팩 지도 프로토콜 (F32 — trailpack://)', () => {
  it('스타일 주소 형식', () => {
    expect(OFFLINE_BASE_TILE_URL).toBe('trailpack://base/{z}/{x}/{y}');
    expect(OFFLINE_DEM_TILE_URL).toBe('trailpack://dem/{z}/{x}/{y}');
    expect(OFFLINE_GLYPHS_URL).toBe('trailpack://glyphs/{fontstack}/{range}');
  });

  it('주소 읽기: 타일·글리프, 형식이 틀리면 null', () => {
    expect(parseOfflinePackUrl('trailpack://base/14/13970/6340')).toEqual({
      type: OfflinePackRequestType.TILE,
      kind: OfflinePackTileKind.BASE,
      tile: TILE,
    });
    expect(parseOfflinePackUrl('trailpack://glyphs/Noto%20Sans%20Regular/0-255')).toEqual({
      type: OfflinePackRequestType.GLYPH,
      fontStack: 'Noto Sans Regular',
      range: '0-255',
    });
    expect(parseOfflinePackUrl('trailpack://base/1/5/0')).toBeNull();
    expect(parseOfflinePackUrl('trailpack://base/../1/0')).toBeNull();
    expect(parseOfflinePackUrl('trailpack://sat/1/0/0')).toBeNull();
    expect(parseOfflinePackUrl('trailpack://glyphs/%E0%A4%A/0-255')).toBeNull();
    expect(parseOfflinePackUrl('https://tiles.openfreemap.org/1/0/0')).toBeNull();
  });

  it('로컬 우선: 색인에 있는 팩의 타일 파일을 돌려주고 네트워크를 부르지 않는다', async () => {
    const harness = createHarness();

    harness.index.set(`base/${TILE.z}/${TILE.x}/${TILE.y}`, PACK_KEY);
    await harness.storage.port.writeBytes(
      buildTilePath(PACK_KEY, OfflinePackTileKind.BASE, TILE),
      new TextEncoder().encode('local-tile'),
    );

    const result = await harness.request('trailpack://base/14/13970/6340');

    expect(decode(result.data)).toBe('local-tile');
    expect(harness.calls).toHaveLength(0);
  });

  it('공용 글리프도 저장한 파일을 먼저 쓴다', async () => {
    const harness = createHarness();
    const path = buildGlyphPath('Noto Sans Regular', '0-255', ['Noto Sans Regular']) ?? '';

    await harness.storage.port.writeBytes(path, new TextEncoder().encode('local-glyph'));

    const result = await harness.request('trailpack://glyphs/Noto Sans Regular/0-255');

    expect(decode(result.data)).toBe('local-glyph');
    expect(harness.calls).toHaveLength(0);
  });

  it('없으면 온라인일 때 원래 주소에서 받는다 (벡터는 TileJSON 템플릿, 쿠키 없음)', async () => {
    const harness = createHarness();
    const base = await harness.request('trailpack://base/14/13970/6340');
    const dem = await harness.request('trailpack://dem/12/3492/1585');
    const glyph = await harness.request('trailpack://glyphs/Noto Sans Regular/256-511');

    expect(decode(base.data)).toBe(
      'remote:https://tiles.openfreemap.org/planet/20261201_001001_pt/14/13970/6340.pbf',
    );
    expect(decode(dem.data)).toBe(
      'remote:https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/3492/1585.png',
    );
    expect(decode(glyph.data)).toBe(
      'remote:https://demotiles.maplibre.org/font/Noto%20Sans%20Regular/256-511.pbf',
    );
    expect(harness.calls.every((call) => call.init.credentials === 'omit')).toBe(true);
  });

  it('색인에는 있지만 파일이 없으면 네트워크로 받는다', async () => {
    const harness = createHarness();

    harness.index.set(`base/${TILE.z}/${TILE.x}/${TILE.y}`, PACK_KEY);

    const result = await harness.request('trailpack://base/14/13970/6340');

    expect(decode(result.data)).toContain('remote:');
  });

  it('온라인 기본 지도 404·204는 빈 타일, DEM 오류는 실패', async () => {
    const empty = createHarness({ status: 204 });
    const missing = createHarness({ status: 404 });

    expect((await empty.request('trailpack://base/14/13970/6340')).data).toEqual(new ArrayBuffer(0));
    expect((await missing.request('trailpack://base/14/13970/6340')).data).toEqual(new ArrayBuffer(0));
    await expect(missing.request('trailpack://dem/12/3492/1585')).rejects.toThrow();
  });

  it('오프라인이고 파일도 없으면: 기본 지도는 빈 타일, DEM·글리프는 실패 — 네트워크를 부르지 않는다', async () => {
    const harness = createHarness({ isOnline: false });

    expect((await harness.request('trailpack://base/14/13970/6340')).data).toEqual(new ArrayBuffer(0));
    await expect(harness.request('trailpack://dem/12/3492/1585')).rejects.toThrow(
      OFFLINE_RESOURCE_MISSING_MESSAGE,
    );
    await expect(harness.request('trailpack://glyphs/Noto Sans Regular/0-255')).rejects.toThrow(
      OFFLINE_RESOURCE_MISSING_MESSAGE,
    );
    expect(harness.calls).toHaveLength(0);
    expect(harness.getTemplateRequests()).toBe(0);
  });

  it('오프라인이어도 저장한 타일은 보인다', async () => {
    const harness = createHarness({ isOnline: false });
    const demTile = { z: 12, x: 3492, y: 1585 };

    harness.index.set(`dem/${demTile.z}/${demTile.x}/${demTile.y}`, PACK_KEY);
    await harness.storage.port.writeBytes(
      buildTilePath(PACK_KEY, OfflinePackTileKind.DEM, demTile),
      new TextEncoder().encode('local-dem'),
    );

    expect(decode((await harness.request('trailpack://dem/12/3492/1585')).data)).toBe('local-dem');
  });

  it('스타일이 쓰지 않는 폰트 스택·잘못된 범위·형식이 틀린 주소는 로컬·네트워크 모두 찾지 않고 실패', async () => {
    const harness = createHarness();

    await expect(harness.request('trailpack://glyphs/..%2F..%2Fsecret/0-255')).rejects.toThrow();
    await expect(harness.request('trailpack://glyphs/Noto Sans Regular/0-1')).rejects.toThrow();
    await expect(harness.request('trailpack://base/x/y/z')).rejects.toThrow();
    expect(harness.calls).toHaveLength(0);
  });
});
