import { describe, expect, it } from 'vitest';
import {
  TRAIL_TILE_VERSION,
  decodeTrailTile,
  deriveKfsNodeId,
  encodeTrailTile,
  listTrailTileCellKeys,
  toTrailTileCellKey,
} from '@shared/domain/trailtile/TrailTileFormat';
import { isTrailTileManifest } from '@shared/domain/trailtile/TrailTileManifest';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import { SacScale } from '@shared/model/SacScale';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';

const OSM_TRAIL: Trail = {
  id: 'way/101',
  kind: TrailKind.PATH,
  name: '백운대 길',
  sacScale: SacScale.MOUNTAIN_HIKING,
  points: [
    { lng: 126.97654321, lat: 37.65812345 },
    { lng: 126.9771, lat: 37.6589 },
  ],
  nodeIds: ['5001', '5002'],
};

const KFS_TRAIL: Trail = {
  id: 'kfs/113050202/27058/0',
  kind: TrailKind.PATH,
  points: [
    { lng: 126.9771, lat: 37.6589 },
    { lng: 126.978123, lat: 37.659456 },
  ],
  nodeIds: ['5002', deriveKfsNodeId({ lng: 126.978123, lat: 37.659456 })],
};

const BUILT_AT = '2026-12-03T13:00:00.000Z';

const PEAK: Poi = { id: 'node/9', kind: PoiKind.PEAK, name: '백운대', point: { lng: 126.9779, lat: 37.6588 }, elevation: 836 };

describe('칸 키 (0.1° 격자)', () => {
  it('경도·위도에 10을 곱해 내림한다', () => {
    expect(toTrailTileCellKey(126.97, 37.65)).toBe('1269_376');
    expect(toTrailTileCellKey(127.0, 38.0)).toBe('1270_380');
    expect(toTrailTileCellKey(126.999999, 37.999999)).toBe('1269_379');
  });

  it('영역과 겹치는 칸을 남→북, 서→동 순으로 나열한다', () => {
    expect(listTrailTileCellKeys({ south: 37.62, west: 126.93, north: 37.7, east: 127.03 })).toEqual([
      '1269_376',
      '1270_376',
      '1269_377',
      '1270_377',
    ]);
  });

  it('한 칸 안의 영역은 칸 하나', () => {
    expect(listTrailTileCellKeys({ south: 37.61, west: 126.91, north: 37.65, east: 126.95 })).toEqual(['1269_376']);
  });
});

describe('산림청 노드 id', () => {
  it('좌표 소수 6자리로 만든다 (위도, 경도 순)', () => {
    expect(deriveKfsNodeId({ lng: 126.9781234, lat: 37.6594561 })).toBe('kfs:37.659456,126.978123');
  });

  it('같은 좌표면 같은 id', () => {
    expect(deriveKfsNodeId({ lng: 127.1, lat: 37.5 })).toBe(deriveKfsNodeId({ lng: 127.1000001, lat: 37.4999999 }));
  });
});

describe('타일 인코딩·디코딩', () => {
  it('왕복하면 같은 등산로·POI가 된다 (좌표는 소수 6자리)', () => {
    const decoded = decodeTrailTile(encodeTrailTile({ trails: [OSM_TRAIL, KFS_TRAIL], pois: [PEAK], builtAt: BUILT_AT }));

    expect(decoded.trails).toEqual([
      {
        ...OSM_TRAIL,
        points: [
          { lng: 126.976543, lat: 37.658123 },
          { lng: 126.9771, lat: 37.6589 },
        ],
      },
      KFS_TRAIL,
    ]);
    expect(decoded.pois).toEqual([PEAK]);
    expect(decoded.builtAt).toBe(BUILT_AT);
  });

  it('인코딩 형식: 평탄한 좌표 배열과 숫자 노드 id, 산림청 좌표 id는 0', () => {
    const tile = encodeTrailTile({ trails: [KFS_TRAIL], pois: [], builtAt: BUILT_AT });

    expect(tile).toEqual({
      v: TRAIL_TILE_VERSION,
      b: BUILT_AT,
      t: [{ i: 'kfs/113050202/27058/0', k: 'path', c: [126.9771, 37.6589, 126.978123, 37.659456], d: [5002, 0] }],
      p: [],
    });
  });

  it('선택 필드가 없으면 키를 만들지 않는다', () => {
    const tile = encodeTrailTile({
      trails: [],
      pois: [{ id: 'kfs-spot/1/2', kind: PoiKind.VIEWPOINT, point: { lng: 127, lat: 37 } }],
      builtAt: BUILT_AT,
    });

    expect(tile.p).toEqual([{ i: 'kfs-spot/1/2', k: 'viewpoint', c: [127, 37] }]);
  });

  it.each([
    ['버전이 다름', { v: 2, b: 'x', t: [], p: [] }],
    ['빌드 시각(b) 누락', { v: 1, t: [], p: [] }],
    ['빌드 시각(b)이 빈 문자열', { v: 1, b: '', t: [], p: [] }],
    ['배열이 아님', { v: 1, b: 'x', t: {}, p: [] }],
    ['등산로 종류가 enum 밖', { v: 1, b: 'x', t: [{ i: 'way/1', k: 'road', c: [127, 37, 127.1, 37.1], d: [1, 2] }], p: [] }],
    ['점이 2개 미만', { v: 1, b: 'x', t: [{ i: 'way/1', k: 'path', c: [127, 37], d: [1] }], p: [] }],
    ['좌표·노드 수 불일치', { v: 1, b: 'x', t: [{ i: 'way/1', k: 'path', c: [127, 37, 127.1, 37.1], d: [1] }], p: [] }],
    ['위도 범위 밖', { v: 1, b: 'x', t: [{ i: 'way/1', k: 'path', c: [127, 95, 127.1, 37.1], d: [1, 2] }], p: [] }],
    ['음수 노드 id', { v: 1, b: 'x', t: [{ i: 'way/1', k: 'path', c: [127, 37, 127.1, 37.1], d: [-1, 2] }], p: [] }],
    ['소수 노드 id', { v: 1, b: 'x', t: [{ i: 'way/1', k: 'path', c: [127, 37, 127.1, 37.1], d: [1.5, 2] }], p: [] }],
    ['POI 종류가 enum 밖', { v: 1, b: 'x', t: [], p: [{ i: 'node/1', k: 'bar', c: [127, 37] }] }],
    ['POI 좌표 길이', { v: 1, b: 'x', t: [], p: [{ i: 'node/1', k: 'peak', c: [127] }] }],
    ['id가 문자열이 아님', { v: 1, b: 'x', t: [], p: [{ i: 1, k: 'peak', c: [127, 37] }] }],
    ['객체가 아님', null],
  ])('형식이 틀리면 타일 전체를 거부한다: %s', (_label, json) => {
    expect(() => decodeTrailTile(json)).toThrow();
  });
});

describe('매니페스트 형식', () => {
  const MANIFEST = {
    version: 1,
    builtAt: '2026-12-03T13:00:00.000Z',
    osmTimestamp: '2026-12-02T21:21:00.000Z',
    kfsReferenceDate: '2016-12-31',
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors, 산림청',
    coverage: { south: 33, west: 124.5, north: 38.7, east: 132 },
    cells: ['1269_376', '1270_376'],
  };

  it('올바른 매니페스트를 받아들인다 (osmTimestamp는 null 가능)', () => {
    expect(isTrailTileManifest(MANIFEST)).toBe(true);
    expect(isTrailTileManifest({ ...MANIFEST, osmTimestamp: null })).toBe(true);
  });

  it.each([
    ['버전', { ...MANIFEST, version: 2 }],
    ['cells가 문자열 배열이 아님', { ...MANIFEST, cells: [1] }],
    ['coverage 누락', { ...MANIFEST, coverage: undefined }],
    ['builtAt 누락', { ...MANIFEST, builtAt: 1 }],
  ])('틀린 매니페스트를 거부한다: %s', (_label, value) => {
    expect(isTrailTileManifest(value)).toBe(false);
  });
});
