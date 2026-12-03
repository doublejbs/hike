import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeTrailTile, deriveKfsNodeId } from '@shared/domain/trailtile/TrailTileFormat';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { convertKfsPoint } from '../scripts/trail-tiles/KfsCoordinate';
import type { KfsSegment, KfsSpot } from '../scripts/trail-tiles/KfsReader';
import { readKfsArchive } from '../scripts/trail-tiles/KfsReader';
import { mergeKfsIntoOsm } from '../scripts/trail-tiles/KfsMerge';
import { buildTrailTiles } from '../scripts/trail-tiles/TrailTileBuilder';
import { listTrailTileProblems } from '../scripts/trail-tiles/TrailTileDirectoryCheck';
import { resolveTrailTileRequest } from '../scripts/trail-tiles/TrailTilesVitePlugin';

const TM_WKT =
  'PROJCS["PCS_ITRF2000_TM",GEOGCS["GCS_ITRF_2000",DATUM["D_ITRF_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",127.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]';

/** 기준점에서 동·북으로 미터만큼 떨어진 점 (테스트 범위 수백 m에서 충분히 정확한 근사) */
const ORIGIN: GeoPoint = { lng: 127.2, lat: 37.6 };
const METERS_PER_DEGREE_LAT = 111_320;
const offset = (eastMeters: number, northMeters: number): GeoPoint => ({
  lng: ORIGIN.lng + eastMeters / (METERS_PER_DEGREE_LAT * Math.cos((ORIGIN.lat * Math.PI) / 180)),
  lat: ORIGIN.lat + northMeters / METERS_PER_DEGREE_LAT,
});

const distanceMeters = (a: GeoPoint, b: GeoPoint): number => {
  const dx = (a.lng - b.lng) * METERS_PER_DEGREE_LAT * Math.cos((ORIGIN.lat * Math.PI) / 180);
  const dy = (a.lat - b.lat) * METERS_PER_DEGREE_LAT;

  return Math.hypot(dx, dy);
};

/** 동쪽으로 400 m, 100 m마다 노드(1–5)가 있는 OSM 길 */
const OSM_TRAIL: Trail = {
  id: 'way/1',
  kind: TrailKind.PATH,
  points: [0, 100, 200, 300, 400].map((east) => offset(east, 0)),
  nodeIds: ['1', '2', '3', '4', '5'],
};
const OSM_VIEWPOINT: Poi = { id: 'node/70', kind: PoiKind.VIEWPOINT, point: offset(0, 2000) };
const OSM_PEAK: Poi = { id: 'node/71', kind: PoiKind.PEAK, name: '봉', point: offset(500, 2000) };

const segment = (serial: number, points: GeoPoint[], name?: string): KfsSegment => ({
  mountainCode: '111100101',
  serial,
  paths: [points],
  ...(name === undefined ? {} : { name }),
});

const merge = (segments: KfsSegment[], spots: KfsSpot[] = []) =>
  mergeKfsIntoOsm({
    osm: { trails: [OSM_TRAIL], pois: [OSM_VIEWPOINT, OSM_PEAK] },
    kfs: { segments, spots },
  });

const kfsTrails = (trails: Trail[]): Trail[] => trails.filter((trail) => trail.id.startsWith('kfs/'));

describe('산림청 좌표 변환', () => {
  it('TM 중부원점 원점은 (127°, 38°)', () => {
    const point = convertKfsPoint(200_000, 600_000, { wkt: TM_WKT });

    expect(point?.lng).toBeCloseTo(127, 9);
    expect(point?.lat).toBeCloseTo(38, 9);
  });

  it('북한산 지점을 경위도로 바꾼다 (proj4 기준값과 1e-6° 안)', () => {
    const point = convertKfsPoint(194_062.6264, 558_050.8069, { wkt: TM_WKT });

    expect(Math.abs((point?.lng ?? 0) - 126.9327449)).toBeLessThan(1e-6);
    expect(Math.abs((point?.lat ?? 0) - 37.622036)).toBeLessThan(1e-6);
  });

  it('wkid 4326이면 경위도 그대로 (x=경도, y=위도)', () => {
    expect(convertKfsPoint(126.6065, 33.3287, { wkid: 4326 })).toEqual({ lng: 126.6065, lat: 33.3287 });
  });

  it('범위(위도 32–39.5°, 경도 124–132°) 밖이면 null', () => {
    expect(convertKfsPoint(-5_000_000, 600_000, { wkt: TM_WKT })).toBeNull();
    expect(convertKfsPoint(139.1, 35.1, { wkid: 4326 })).toBeNull();
  });
});

describe('산림청 묶음 읽기', () => {
  const esriLines = {
    geometryType: 'esriGeometryPolyline',
    spatialReference: { wkt: TM_WKT },
    features: [
      {
        attributes: { MNTN_CODE: '113050202', PMNTN_SN: 27058, PMNTN_NM: '평창동구간' },
        geometry: {
          paths: [
            [
              [198_428.8, 557_026.7],
              [198_423.5, 557_021.6],
            ],
            [
              [198_400, 557_000],
              [198_390, 556_990],
            ],
          ],
        },
      },
      {
        attributes: { MNTN_CODE: '113050202', PMNTN_SN: 27059, PMNTN_NM: ' ' },
        geometry: {
          paths: [
            [
              [198_300, 557_100],
              [198_310, 557_110],
            ],
          ],
        },
      },
    ],
  };
  const esriSpots = {
    geometryType: 'esriGeometryPoint',
    spatialReference: { wkt: TM_WKT },
    features: [
      {
        attributes: { MNTN_CODE: '113050202', PMNTN_SPOT: 44700, MANAGE_SP2: '조망점', DETAIL_SPO: '분기,벤치, 조망점' },
        geometry: { x: 194_062.6264, y: 558_050.8069 },
      },
    ],
  };
  const inner = zipSync({
    'PMNTN_a.json': strToU8(JSON.stringify(esriLines)),
    'PMNTN_SPOT_a.json': strToU8(JSON.stringify(esriSpots)),
    'readme.txt': strToU8('좌표계 설명'),
  });
  const shapefileZip = zipSync({ 'PMNTN_a.shp': new Uint8Array([1, 2, 3]) });
  const archive = zipSync({
    'mountain/113050202_geojson.zip': inner,
    'mountain/113050202.zip': shapefileZip,
    'mountain/113050202_gpx.zip': shapefileZip,
  });

  it('_geojson.zip 안의 구간과 지점을 geometryType으로 구분해 읽는다', () => {
    const data = readKfsArchive(archive);

    expect(data.segments.map((item) => [item.mountainCode, item.serial, item.name, item.paths.length])).toEqual([
      ['113050202', 27058, '평창동구간', 2],
      ['113050202', 27059, undefined, 1],
    ]);
    expect(data.segments[0]?.paths[0]?.[0]?.lng).toBeGreaterThan(126.9);
    expect(data.segments[0]?.paths[0]?.[0]?.lat).toBeGreaterThan(37.5);
    expect(data.spots).toHaveLength(1);
    expect(data.spots[0]).toMatchObject({
      mountainCode: '113050202',
      serial: 44700,
      category: '조망점',
      details: ['분기', '벤치', '조망점'],
    });
    expect(Math.abs((data.spots[0]?.point.lng ?? 0) - 126.9327449)).toBeLessThan(1e-6);
  });
});

describe('산림청 구간을 OSM에 합치기', () => {
  it('OSM 길과 겹치는 구간은 버린다', () => {
    const result = merge([segment(1, [offset(0, 5), offset(400, 5)])]);

    expect(kfsTrails(result.trails)).toEqual([]);
    expect(result.trails[0]).toEqual(OSM_TRAIL);
  });

  it('떨어진 구간은 통째로 남긴다: 10 m 이하 간격으로 점을 끼우고, 노드 id는 좌표에서 만든다', () => {
    const result = merge([segment(7, [offset(0, 500), offset(300, 500)], '능선길')]);
    const [trail] = kfsTrails(result.trails);

    expect(trail).toMatchObject({ id: 'kfs/111100101/7/0', kind: TrailKind.PATH, name: '능선길' });
    expect(trail?.points).toHaveLength(31);
    expect(trail?.nodeIds).toEqual(trail?.points.map((point) => deriveKfsNodeId(point)));
    expect(trail?.sacScale).toBeUndefined();

    for (let i = 1; i < (trail?.points.length ?? 0); i += 1) {
      expect(distanceMeters(trail!.points[i - 1]!, trail!.points[i]!)).toBeLessThanOrEqual(10.001);
    }
  });

  it('일부만 겹치면 덮이지 않은 부분만 남기고, 끝점이 OSM 노드 25 m 안이면 그 노드로 잇는다', () => {
    // OSM 노드 3(동쪽 200 m)에서 북쪽으로 305 m — 31등분(9.84 m 간격) 중 앞 3점(0·9.8·19.7 m)이 덮인다
    const result = merge([segment(2, [offset(200, 0), offset(200, 305)])]);
    const [trail] = kfsTrails(result.trails);

    expect(trail?.id).toBe('kfs/111100101/2/0');
    expect(trail?.nodeIds[0]).toBe('3');
    expect(trail?.points[0]).toEqual(OSM_TRAIL.points[2]);
    expect(trail?.points).toHaveLength(30);
    expect(distanceMeters(trail!.points.at(-1)!, offset(200, 305))).toBeLessThan(0.01);
    expect(trail?.nodeIds.at(-1)).toBe(deriveKfsNodeId(trail!.points.at(-1)!));
  });

  it('덮이지 않은 부분이 50 m 미만이면 버린다', () => {
    const result = merge([segment(3, [offset(100, 0), offset(100, 45)])]);

    expect(kfsTrails(result.trails)).toEqual([]);
  });

  it('산림청 구간끼리 끝점이 3 m 안이면 먼저 나온 끝점으로 합친다', () => {
    const result = merge([
      segment(4, [offset(0, 1000), offset(200, 1000)]),
      segment(5, [offset(202, 1000), offset(400, 1000)]),
    ]);
    const [first, second] = kfsTrails(result.trails);

    expect(second?.points[0]).toEqual(first?.points.at(-1));
    expect(second?.nodeIds[0]).toBe(first?.nodeIds.at(-1));
  });

  it('한 피처의 path가 여러 개면 조각 순번을 이어서 붙인다', () => {
    const result = merge([
      {
        mountainCode: '111100101',
        serial: 6,
        paths: [
          [offset(0, 3000), offset(100, 3000)],
          [offset(0, 3100), offset(100, 3100)],
        ],
      },
    ]);

    expect(kfsTrails(result.trails).map((trail) => trail.id)).toEqual(['kfs/111100101/6/0', 'kfs/111100101/6/1']);
  });

  it('지점: 분류 규칙으로 POI를 만들고, 같은 종류의 OSM POI가 100 m 안에 있으면 버린다', () => {
    const spot = (serial: number, point: GeoPoint, category: string | undefined, details: string[]): KfsSpot => ({
      mountainCode: '111100101',
      serial,
      point,
      details,
      ...(category === undefined ? {} : { category }),
    });
    const result = merge(
      [],
      [
        spot(1, offset(0, 5000), '기타', ['대피소']),
        spot(2, offset(100, 5000), '음수대', []),
        spot(3, offset(200, 5000), '기타', ['목계단끝', '약수터']),
        spot(4, offset(300, 5000), '조망점', ['조망점']),
        spot(5, offset(400, 5000), '시종점', ['시종점', '주차장']),
        spot(6, offset(500, 5000), '벤치', ['벤치']),
        spot(7, offset(50, 2000), '조망점', []),
        spot(8, offset(520, 2000), '조망점', []),
      ],
    );
    const kfsPois = result.pois.filter((poi) => poi.id.startsWith('kfs-spot/'));

    expect(kfsPois.map((poi) => [poi.id, poi.kind])).toEqual([
      ['kfs-spot/111100101/1', PoiKind.SHELTER],
      ['kfs-spot/111100101/2', PoiKind.SPRING],
      ['kfs-spot/111100101/3', PoiKind.SPRING],
      ['kfs-spot/111100101/4', PoiKind.VIEWPOINT],
      ['kfs-spot/111100101/5', PoiKind.PARKING],
      ['kfs-spot/111100101/8', PoiKind.VIEWPOINT],
    ]);
    expect(kfsPois.every((poi) => poi.name === undefined && poi.elevation === undefined)).toBe(true);
    expect(result.pois.slice(0, 2)).toEqual([OSM_VIEWPOINT, OSM_PEAK]);
  });
});

describe('타일로 나누기', () => {
  const BUILT_AT = '2026-12-03T13:00:00.000Z';
  const OSM_TIMESTAMP = '2026-12-02T21:21:00.000Z';
  const crossing: Trail = {
    id: 'way/9',
    kind: TrailKind.TRACK,
    points: [
      { lng: 126.95, lat: 37.55 },
      { lng: 127.25, lat: 37.55 },
    ],
    nodeIds: ['91', '92'],
  };
  const peak: Poi = { id: 'node/5', kind: PoiKind.PEAK, point: { lng: 127.33, lat: 37.41 } };

  it('선분이 지나는 모든 칸에 길을 넣고, POI는 그 칸에만 넣는다', () => {
    const { tiles, manifest } = buildTrailTiles({ trails: [crossing], pois: [peak], builtAt: BUILT_AT, osmTimestamp: OSM_TIMESTAMP });

    expect([...tiles.keys()].sort()).toEqual(['1269_375', '1270_375', '1271_375', '1272_375', '1273_374']);
    expect(manifest.cells).toEqual(['1269_375', '1270_375', '1271_375', '1272_375', '1273_374']);
    expect(decodeTrailTile(tiles.get('1271_375')).trails.map((trail) => trail.id)).toEqual(['way/9']);
    expect(decodeTrailTile(tiles.get('1273_374')).pois.map((poi) => poi.id)).toEqual(['node/5']);
    expect(decodeTrailTile(tiles.get('1273_374')).trails).toEqual([]);
  });

  it('칸에 꼭짓점 없이 모서리만 스치는 짧은 구간도 그 칸에 넣는다 (정확한 격자 순회)', () => {
    const clip: Trail = {
      id: 'way/10',
      kind: TrailKind.TRACK,
      points: [
        { lng: 126.981, lat: 37.5985 },
        { lng: 127.019, lat: 37.6025 },
      ],
      nodeIds: ['101', '102'],
    };
    const { tiles } = buildTrailTiles({ trails: [clip], pois: [], builtAt: BUILT_AT, osmTimestamp: null });

    expect([...tiles.keys()].sort()).toEqual(['1269_375', '1269_376', '1270_376']);
  });

  it('칸은 소수 6자리로 반올림한 좌표로 정한다 (앱이 받는 좌표와 같은 칸)', () => {
    const edge: Trail = {
      id: 'way/11',
      kind: TrailKind.PATH,
      points: [
        { lng: 127.2999996, lat: 37.55 },
        { lng: 127.2999998, lat: 37.56 },
      ],
      nodeIds: ['111', '112'],
    };
    const { tiles } = buildTrailTiles({ trails: [edge], pois: [], builtAt: BUILT_AT, osmTimestamp: null });

    expect([...tiles.keys()]).toEqual(['1273_375']);
  });

  it('모든 칸 파일에 빌드 시각(b)을 넣는다', () => {
    const { tiles } = buildTrailTiles({ trails: [crossing], pois: [peak], builtAt: BUILT_AT, osmTimestamp: null });

    expect([...tiles.values()].every((tile) => tile.b === BUILT_AT)).toBe(true);
  });

  it('매니페스트 필드', () => {
    const { manifest } = buildTrailTiles({ trails: [crossing], pois: [], builtAt: BUILT_AT, osmTimestamp: null });

    expect(manifest).toEqual({
      version: 1,
      builtAt: BUILT_AT,
      osmTimestamp: null,
      kfsReferenceDate: '2016-12-31',
      license: 'ODbL-1.0',
      attribution: '© OpenStreetMap contributors, 산림청',
      coverage: { south: 33, west: 124.5, north: 38.7, east: 132 },
      cells: ['1269_375', '1270_375', '1271_375', '1272_375'],
    });
  });
});

describe('배포 전 타일 폴더 검사', () => {
  const MANIFEST = {
    version: 1,
    builtAt: '2026-12-03T13:00:00.000Z',
    osmTimestamp: null,
    kfsReferenceDate: '2016-12-31',
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors, 산림청',
    coverage: { south: 33, west: 124.5, north: 38.7, east: 132 },
    cells: ['1269_376', '1270_376'],
  };

  const withDirectory = async (files: Record<string, string>, check: (dir: string) => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), 'trail-tiles-'));

    try {
      for (const [name, content] of Object.entries(files)) {
        writeFileSync(join(dir, name), content);
      }

      await check(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('매니페스트와 모든 칸 파일이 있으면 문제 없음', async () => {
    await withDirectory(
      { 'manifest.json': JSON.stringify(MANIFEST), '1269_376.json': '{}', '1270_376.json': '{}' },
      async (dir) => {
        await expect(listTrailTileProblems(dir)).resolves.toEqual([]);
      },
    );
  });

  it('매니페스트가 없거나 형식이 틀리면 문제로 보고한다', async () => {
    await withDirectory({}, async (dir) => {
      expect(await listTrailTileProblems(dir)).toHaveLength(1);
    });
    await withDirectory({ 'manifest.json': '{"version":9}' }, async (dir) => {
      expect(await listTrailTileProblems(dir)).toHaveLength(1);
    });
  });

  it('매니페스트에 있는데 파일이 없는 칸을 모두 보고한다', async () => {
    await withDirectory({ 'manifest.json': JSON.stringify(MANIFEST) }, async (dir) => {
      const problems = await listTrailTileProblems(dir);

      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('1269_376');
      expect(problems[0]).toContain('1270_376');
    });
  });
});

describe('dev 서버 타일 경로 해석', () => {
  it.each([
    ['매니페스트', '/trail-tiles/v1/manifest.json', { handled: true, fileName: 'manifest.json' }],
    ['칸 파일 (쿼리 무시)', '/trail-tiles/v1/1269_376.json?t=1', { handled: true, fileName: '1269_376.json' }],
    ['상위 경로', '/trail-tiles/v1/../x.json', { handled: true, fileName: null }],
    ['인코딩된 상위 경로', '/trail-tiles/v1/%2e%2e%2fx.json', { handled: true, fileName: null }],
    ['하위 폴더', '/trail-tiles/v1/a/b.json', { handled: true, fileName: null }],
    ['json 아님', '/trail-tiles/v1/manifest.txt', { handled: true, fileName: null }],
    ['다른 경로', '/assets/app.js', { handled: false }],
    ['접두사만 비슷함', '/trail-tiles/v10/manifest.json', { handled: false }],
  ])('%s', (_label, url, expected) => {
    expect(resolveTrailTileRequest(url)).toEqual(expected);
  });
});
