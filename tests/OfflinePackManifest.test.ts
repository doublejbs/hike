import { describe, expect, it } from 'vitest';
import { OfflinePackStatus } from '@mobile/model/OfflinePackStatus';
import { OfflinePackTileKind } from '@mobile/model/OfflinePackTileKind';
import { base64ToBytes, bytesToBase64 } from '@mobile/util/Base64Bytes';
import type { OfflinePackManifest } from '@mobile/util/OfflinePackManifest';
import {
  OFFLINE_PACK_MANIFEST_VERSION,
  parseOfflinePackManifest,
  parseOfflinePackManifestText,
  serializeOfflinePackManifest,
} from '@mobile/util/OfflinePackManifest';
import {
  buildGlyphPath,
  buildManifestPath,
  buildPackDirectory,
  buildTilePath,
  isPackKey,
  isSafeOfflinePackPath,
  isValidGlyphRange,
  toPackKey,
} from '@mobile/util/OfflinePackPaths';
import { isAllowedOfflinePackUrl, readBaseTileTemplate } from '@mobile/util/OfflinePackSources';
import { BASE_TEMPLATE, createPackPlan } from './OfflinePackFakes';

const FONTS = ['Noto Sans Regular'];

const createManifest = (overrides: Partial<OfflinePackManifest> = {}): OfflinePackManifest => {
  const plan = createPackPlan();

  return {
    version: OFFLINE_PACK_MANIFEST_VERSION,
    packKey: toPackKey(plan.id) ?? '',
    planId: plan.id,
    ownerUserId: 'user-a',
    plan,
    savedAt: '2026-12-09T03:00:00.000Z',
    status: OfflinePackStatus.COMPLETE,
    plannedTileCount: 30,
    baseTiles: ['14/13970/6340'],
    demTiles: ['12/3492/1585'],
    byteSize: 1234,
    minZoom: 10,
    baseMaxZoom: 14,
    demMaxZoom: 12,
    ...overrides,
  };
};

describe('오프라인 팩 경로 (F32 — OfflinePackPaths)', () => {
  it('계획 id는 경로에 그대로 넣지 않고 UTF-8 16진수로 바꾼다', () => {
    expect(toPackKey('plan-1')).toBe('plan-706c616e2d31');
    expect(toPackKey('../../etc')).toBe('plan-2e2e2f2e2e2f657463');
    expect(toPackKey('한')).toBe('plan-ed959c');
    expect(isPackKey(toPackKey('../../etc'))).toBe(true);
  });

  it('빈 id·64자 넘는 id·문자열이 아닌 값은 거부', () => {
    expect(toPackKey('')).toBeNull();
    expect(toPackKey('a'.repeat(65))).toBeNull();
    expect(toPackKey(42)).toBeNull();
    expect(toPackKey(null)).toBeNull();
  });

  it('폴더 이름 검사: 이 코드가 만든 형식만 팩으로 본다', () => {
    expect(isPackKey('glyphs')).toBe(false);
    expect(isPackKey('plan-')).toBe(false);
    expect(isPackKey('plan-abc')).toBe(false);
    expect(isPackKey('plan-../x')).toBe(false);
    expect(isPackKey('PLAN-AB')).toBe(false);
  });

  it('경로 레이아웃: 매니페스트·타일·공용 글리프', () => {
    const packKey = toPackKey('plan-1') ?? '';

    expect(buildPackDirectory(packKey)).toBe(`offline-packs/${packKey}`);
    expect(buildManifestPath(packKey)).toBe(`offline-packs/${packKey}/manifest.json`);
    expect(buildTilePath(packKey, OfflinePackTileKind.BASE, { z: 14, x: 13970, y: 6340 })).toBe(
      `offline-packs/${packKey}/base/14/13970/6340.pbf`,
    );
    expect(buildTilePath(packKey, OfflinePackTileKind.DEM, { z: 12, x: 3492, y: 1585 })).toBe(
      `offline-packs/${packKey}/dem/12/3492/1585.png`,
    );
    expect(buildGlyphPath('Noto Sans Regular', '0-255', FONTS)).toBe(
      'offline-packs/glyphs/Noto_Sans_Regular/0-255.pbf',
    );
  });

  it('잘못된 팩 이름·타일 좌표·폰트·글리프 범위는 경로를 만들지 않는다', () => {
    expect(() => buildPackDirectory('../evil')).toThrow();
    expect(() => buildTilePath('plan-00', OfflinePackTileKind.BASE, { z: 2, x: 4, y: 0 })).toThrow();
    expect(() => buildTilePath('plan-00', OfflinePackTileKind.BASE, { z: -1, x: 0, y: 0 })).toThrow();
    expect(() => buildTilePath('plan-00', OfflinePackTileKind.BASE, { z: 1.5, x: 0, y: 0 })).toThrow();
    expect(buildGlyphPath('../../secret', '0-255', FONTS)).toBeNull();
    expect(buildGlyphPath('Noto Sans Regular', '../0-255', FONTS)).toBeNull();
    expect(isValidGlyphRange('256-511')).toBe(true);
    expect(isValidGlyphRange('0-256')).toBe(false);
    expect(isValidGlyphRange('1-256')).toBe(false);
  });

  it('저장소 어댑터의 마지막 경로 검사: offline-packs 아래, `..`·절대 경로·역슬래시 없음', () => {
    expect(isSafeOfflinePackPath('offline-packs')).toBe(true);
    expect(isSafeOfflinePackPath('offline-packs/plan-00/base/1/0/0.pbf')).toBe(true);
    expect(isSafeOfflinePackPath('offline-packs/../secret')).toBe(false);
    expect(isSafeOfflinePackPath('/offline-packs/x')).toBe(false);
    expect(isSafeOfflinePackPath('offline-packs//x')).toBe(false);
    expect(isSafeOfflinePackPath('offline-packs/a\\b')).toBe(false);
    expect(isSafeOfflinePackPath('other/x')).toBe(false);
    expect(isSafeOfflinePackPath('')).toBe(false);
  });
});

describe('오프라인 팩 매니페스트 검증 (F32 — OfflinePackManifest)', () => {
  it('직렬화한 매니페스트를 그대로 읽는다', () => {
    const manifest = createManifest();

    expect(parseOfflinePackManifestText(serializeOfflinePackManifest(manifest), manifest.packKey)).toEqual(
      manifest,
    );
  });

  it('형식이 틀리면 손상(null): JSON 아님·버전·폴더 이름 불일치·계획 id 불일치·계정 없음·상태·타일 키·숫자', () => {
    const manifest = createManifest();
    const { packKey } = manifest;

    expect(parseOfflinePackManifestText('{', packKey)).toBeNull();
    expect(parseOfflinePackManifest(null, packKey)).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, version: 2 }, packKey)).toBeNull();
    expect(parseOfflinePackManifest(manifest, toPackKey('other') ?? '')).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, planId: 'other' }, packKey)).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, ownerUserId: '' }, packKey)).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, status: 'done' }, packKey)).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, baseTiles: ['14/../1'] }, packKey)).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, byteSize: -1 }, packKey)).toBeNull();
    expect(parseOfflinePackManifest({ ...manifest, savedAt: 'yesterday' }, packKey)).toBeNull();
  });

  it('계획은 validateRoutePlan으로 검증한다 (깨진 계획이면 손상)', () => {
    const manifest = createManifest();
    const broken = { ...manifest, plan: { ...manifest.plan, path: 'nope' } };

    expect(parseOfflinePackManifest(broken, manifest.packKey)).toBeNull();
  });

  it('계획의 모르는 필드는 버린다 (알려진 필드만 복사)', () => {
    const manifest = createManifest();
    const parsed = parseOfflinePackManifest(
      { ...manifest, plan: { ...manifest.plan, injected: '<script>' } },
      manifest.packKey,
    );

    expect(parsed?.plan).not.toHaveProperty('injected');
  });
});

describe('오프라인 팩 요청 주소 (F32 — OfflinePackSources)', () => {
  it('고정 호스트·경로 접두사만 허용', () => {
    expect(isAllowedOfflinePackUrl('https://tiles.openfreemap.org/planet/v1/1/0/0.pbf')).toBe(true);
    expect(isAllowedOfflinePackUrl('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/1/0/0.png')).toBe(
      true,
    );
    expect(
      isAllowedOfflinePackUrl('https://demotiles.maplibre.org/font/Noto%20Sans%20Regular/0-255.pbf'),
    ).toBe(true);
    expect(isAllowedOfflinePackUrl('http://tiles.openfreemap.org/planet')).toBe(false);
    expect(isAllowedOfflinePackUrl('https://tiles.openfreemap.org.evil.example/x')).toBe(false);
    expect(isAllowedOfflinePackUrl('https://user@tiles.openfreemap.org/x')).toBe(false);
    expect(isAllowedOfflinePackUrl('https://tiles.openfreemap.org:8443/x')).toBe(false);
    expect(isAllowedOfflinePackUrl('https://tiles.openfreemap.org/x?token=1')).toBe(false);
    expect(isAllowedOfflinePackUrl('https://s3.amazonaws.com/other-bucket/1.png')).toBe(false);
    expect(isAllowedOfflinePackUrl('not a url')).toBe(false);
  });

  it('TileJSON 템플릿: OpenFreeMap 주소이고 {z}{x}{y}가 있어야 한다', () => {
    expect(readBaseTileTemplate({ tiles: [BASE_TEMPLATE] })).toBe(BASE_TEMPLATE);
    expect(readBaseTileTemplate({ tiles: ['https://evil.example/{z}/{x}/{y}.pbf'] })).toBeNull();
    expect(readBaseTileTemplate({ tiles: ['https://tiles.openfreemap.org/planet/{z}/{x}.pbf'] })).toBeNull();
    expect(readBaseTileTemplate({ tiles: [] })).toBeNull();
    expect(readBaseTileTemplate('x')).toBeNull();
  });
});

describe('base64 변환 (Capacitor Filesystem 바이너리)', () => {
  it('바이트 ↔ base64 왕복, data URL 머리 무시', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    const base64 = bytesToBase64(bytes);

    expect(base64).toBe('AAEC+v8=');
    expect(base64ToBytes(base64)).toEqual(bytes);
    expect(base64ToBytes(`data:application/octet-stream;base64,${base64}`)).toEqual(bytes);
  });
});
