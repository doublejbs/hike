import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { isEastWestTrailData } from '@shared/domain/eastwesttrail/EastWestTrail';
import { computeDistance, EARTH_RADIUS_METERS } from '@shared/domain/geo/GeoMath';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { EastWestTrailBoundaryMethod } from '../scripts/east-west-trail/EastWestTrailBoundaryMethod';
import {
  buildEastWestTrail,
  buildSegmentGraph,
  extractTrailLines,
  formatEastWestTrailJson,
  formatEastWestTrailReport,
} from '../scripts/east-west-trail/EastWestTrailBuilder';
import { extractGpxFromZip, readGpxSegments } from '../scripts/east-west-trail/EastWestTrailGpxReader';
import {
  EAST_WEST_TRAIL_GROUPS,
  EAST_WEST_TRAIL_SECTIONS,
} from '../scripts/east-west-trail/EastWestTrailSections';
import type {
  EastWestTrailGroup,
  EastWestTrailSectionInfo,
} from '../scripts/east-west-trail/EastWestTrailSections';

const LAT = 36.5;
const METERS_PER_DEGREE = (EARTH_RADIUS_METERS * Math.PI) / 180;
const METERS_PER_DEGREE_LNG = METERS_PER_DEGREE * Math.cos((LAT * Math.PI) / 180);
const BUILT_AT = '2026-12-07T00:00:00.000Z';

/** startLng에서 동쪽으로 (fromMeters, toMeters] 구간을 stepMeters 간격으로 걷는 점 (fromMeters 점 포함) */
const walkEast = (
  fromMeters: number,
  toMeters: number,
  stepMeters = 100,
  lat = LAT,
  baseLng = 127,
): GeoPoint[] => {
  const points: GeoPoint[] = [];

  for (let meters = fromMeters; meters < toMeters; meters += stepMeters) {
    points.push({ lng: baseLng + meters / METERS_PER_DEGREE_LNG, lat });
  }

  points.push({ lng: baseLng + toMeters / METERS_PER_DEGREE_LNG, lat });

  return points;
};

const createSection = (
  number: number,
  officialKm: number,
  extra: Partial<EastWestTrailSectionInfo> = {},
) => ({
  number,
  via: [`${number}시작`, `${number}끝`],
  officialKm,
  regions: ['테스트군'],
  ...extra,
});

const SINGLE_GROUP: EastWestTrailGroup[] = [{ firstNumber: 1, lastNumber: 2 }];

const toGeoPoint = ([lng, lat]: [number, number]): GeoPoint => ({ lng, lat });

describe('EastWestTrailSections — 코스정보 상수', () => {
  it('시범운영 32개 구간과 묶음 4개', () => {
    expect(EAST_WEST_TRAIL_SECTIONS).toHaveLength(32);
    expect(EAST_WEST_TRAIL_GROUPS).toEqual([
      { firstNumber: 1, lastNumber: 14 },
      { firstNumber: 20, lastNumber: 22 },
      { firstNumber: 32, lastNumber: 36 },
      { firstNumber: 46, lastNumber: 55 },
    ]);

    const numbers = EAST_WEST_TRAIL_SECTIONS.map((section) => section.number);
    const expected = EAST_WEST_TRAIL_GROUPS.flatMap(({ firstNumber, lastNumber }) =>
      Array.from({ length: lastNumber - firstNumber + 1 }, (_, index) => firstNumber + index),
    );

    expect(numbers).toEqual(expected);
    expect(
      EAST_WEST_TRAIL_SECTIONS.every((section) => section.via.length >= 2 && section.regions.length >= 1),
    ).toBe(true);
  });

  it('공식 거리 합 (묶음별)', () => {
    const sumGroup = (group: EastWestTrailGroup): number =>
      EAST_WEST_TRAIL_SECTIONS.filter(
        (section) => section.number >= group.firstNumber && section.number <= group.lastNumber,
      ).reduce((sum, section) => sum + section.officialKm, 0);

    expect(EAST_WEST_TRAIL_GROUPS.map((group) => Math.round(sumGroup(group) * 10) / 10)).toEqual([
      221.5, 54.7, 84.3, 148.4,
    ]);
  });
});

describe('EastWestTrailGpxReader', () => {
  const GPX = `<?xml version="1.0"?>
<gpx version="1.1"><trk><name>34구간</name>
<trkseg>
  <trkpt lat="36.5" lon="127.0"><ele>-inf</ele></trkpt>
  <trkpt lon="127.001" lat="36.5001"><ele>0</ele></trkpt>
</trkseg>
<trkseg><trkpt lat="91" lon="127"/><trkpt lat="36.6" lon="127.1"/><trkpt lat="36.6" lon="abc"/></trkseg>
</trk>
<rte><rtept lat="36.7" lon="128"/><rtept lat="36.71" lon="128.01"/></rte>
</gpx>`;

  it('trkseg·rte의 점을 {lng, lat}로 읽고 고도·범위 밖 점은 버린다', () => {
    expect(readGpxSegments(GPX)).toEqual([
      [
        { lng: 127, lat: 36.5 },
        { lng: 127.001, lat: 36.5001 },
      ],
      [{ lng: 127.1, lat: 36.6 }],
      [
        { lng: 128, lat: 36.7 },
        { lng: 128.01, lat: 36.71 },
      ],
    ]);
  });

  it('zip 안의 .gpx 하나를 읽는다 (파일 이름 인코딩은 보지 않는다)', () => {
    const bytes = zipSync({ '동서트레일 노선도.gpx': strToU8(GPX), 'readme.txt': strToU8('x') });

    expect(extractGpxFromZip(bytes)).toBe(GPX);
  });

  it('zip에 .gpx가 0개이거나 2개 이상이면 실패한다', () => {
    expect(() => extractGpxFromZip(zipSync({ 'readme.txt': strToU8('x') }))).toThrow();
    expect(() => extractGpxFromZip(zipSync({ 'a.gpx': strToU8(GPX), 'b.GPX': strToU8(GPX) }))).toThrow();
  });
});

describe('EastWestTrailBuilder — 그래프·줄', () => {
  it('2 m 안의 점은 한 꼭짓점으로 합친다', () => {
    const first = walkEast(0, 1000);
    const second = walkEast(1001, 2000);
    const graph = buildSegmentGraph([first, second]);

    expect(graph.points).toHaveLength(first.length + second.length - 1);
    expect(extractTrailLines([first, second])).toHaveLength(1);
  });

  it('50 m 안의 끝끼리는 잇고 그보다 먼 틈은 잇지 않는다', () => {
    const bridged = extractTrailLines([walkEast(0, 6000), walkEast(6003, 12_000)]);

    expect(bridged).toHaveLength(1);
    expect(bridged[0]!.lengthMeters).toBeCloseTo(12_000, -1);

    expect(extractTrailLines([walkEast(0, 6000), walkEast(6060, 12_000)])).toHaveLength(2);
  });

  it('같은 길을 반대로 겹친 짧은 조각은 줄에 영향이 없다', () => {
    const main = walkEast(0, 10_000);
    const duplicate = walkEast(3000, 3500).reverse();
    const lines = extractTrailLines([main, duplicate]);

    expect(lines).toHaveLength(1);
    expect(lines[0]!.lengthMeters).toBeCloseTo(10_000, -1);
  });

  it('곁가지는 줄에서 빠진다', () => {
    const main = walkEast(0, 10_000);
    const branchStart = main[30]!;
    const branch = [branchStart, { lng: branchStart.lng, lat: branchStart.lat + 500 / METERS_PER_DEGREE }];
    const lines = extractTrailLines([main, branch]);

    expect(lines).toHaveLength(1);
    expect(lines[0]!.lengthMeters).toBeCloseTo(10_000, -1);
  });

  it('줄은 서쪽 끝에서 시작하고 조각 방향·순서가 뒤섞여도 이어진다', () => {
    const lines = extractTrailLines([walkEast(5000, 10_000).reverse(), walkEast(0, 5000)]);

    expect(lines).toHaveLength(1);

    const { points, junctionIndices } = lines[0]!;

    expect(points[0]!.lng).toBeLessThan(points.at(-1)!.lng);
    expect(points[0]!.lng).toBeCloseTo(127, 9);
    expect(junctionIndices.length).toBeGreaterThanOrEqual(1);
  });
});

describe('EastWestTrailBuilder — 구간 나누기', () => {
  const build = (segments: GeoPoint[][], sections = [createSection(1, 4), createSection(2, 8)]) =>
    buildEastWestTrail({ segments, sections, groups: SINGLE_GROUP, builtAt: BUILT_AT });

  it('줄 수가 묶음 수와 다르면 실패한다', () => {
    expect(() =>
      buildEastWestTrail({
        segments: [walkEast(0, 12_000)],
        sections: [createSection(1, 4), createSection(2, 8), createSection(3, 10)],
        groups: [
          { firstNumber: 1, lastNumber: 2 },
          { firstNumber: 3, lastNumber: 3 },
        ],
        builtAt: BUILT_AT,
      }),
    ).toThrow();
  });

  it('5 km 미만 줄은 경고하고 버린다', () => {
    const result = build([walkEast(0, 12_000), walkEast(0, 3000, 100, 37.5)]);

    expect(result.data.sections).toHaveLength(2);
    expect(result.warnings.some((warning) => warning.includes('5 km'))).toBe(true);
  });

  it('줄 길이가 묶음 공식 거리 합과 25% 넘게 다르면 실패한다', () => {
    expect(() => build([walkEast(0, 20_000)])).toThrow();
  });

  it('이음점이 없으면 공식 거리 비율 위치에서 자른다', () => {
    const { data, report } = build([walkEast(0, 12_000, 1000)]);

    expect(data.sections.map((section) => section.lengthKm)).toEqual([4, 8]);
    expect(report.map((row) => row.boundaryMethod)).toEqual([
      EastWestTrailBoundaryMethod.LINE_END,
      EastWestTrailBoundaryMethod.RATIO,
    ]);
    // 1 km 간격 꼭짓점 사이의 4 km 지점에는 새 점이 생긴다
    expect(toGeoPoint(data.sections[0]!.path.at(-1)!).lng).toBeCloseTo(127 + 4000 / METERS_PER_DEGREE_LNG, 5);
  });

  it('비율 위치 근처 허용 거리 안의 가장 가까운 이음점에서 자른다', () => {
    // 허용 거리 = min(1.5 km, 4 km의 15% = 600 m). 이음점 3.7 km(300 m)·4.5 km(500 m) 중 가까운 3.7 km
    const { data, report } = build([walkEast(0, 3700), walkEast(3700, 4500), walkEast(4500, 12_000)]);

    expect(data.sections.map((section) => section.lengthKm)).toEqual([3.7, 8.3]);
    expect(report[1]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.JUNCTION);
  });

  it('허용 거리 밖의 이음점은 쓰지 않는다', () => {
    const { data, report } = build([walkEast(0, 4700), walkEast(4700, 12_000)]);

    expect(data.sections.map((section) => section.lengthKm)).toEqual([4, 8]);
    expect(report[1]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.RATIO);
  });

  it('startAnchor가 1 km 안이면 이음점보다 먼저 쓴다', () => {
    const anchor = { lng: 127 + 5000 / METERS_PER_DEGREE_LNG, lat: LAT + 100 / METERS_PER_DEGREE };
    const { data, report } = build(
      [walkEast(0, 4100), walkEast(4100, 12_000)],
      [createSection(1, 4), createSection(2, 8, { startAnchor: anchor })],
    );

    expect(data.sections.map((section) => section.lengthKm)).toEqual([5, 7]);
    expect(report[1]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.ANCHOR);
  });

  it('startAnchor가 1 km 밖이면 경고하고 다른 규칙을 쓴다', () => {
    const anchor = { lng: 127 + 5000 / METERS_PER_DEGREE_LNG, lat: LAT + 2000 / METERS_PER_DEGREE };
    const { report, warnings } = build(
      [walkEast(0, 4100), walkEast(4100, 12_000)],
      [createSection(1, 4), createSection(2, 8, { startAnchor: anchor })],
    );

    expect(report[1]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.JUNCTION);
    expect(warnings.some((warning) => warning.includes('2구간'))).toBe(true);
  });

  it('경계점은 앞 구간의 끝이자 뒤 구간의 시작이고, 단순화해도 양 끝은 남는다', () => {
    const { data } = build([walkEast(0, 12_000, 10)]);
    const [first, second] = data.sections;

    expect(first!.path).toHaveLength(2);
    expect(second!.path).toHaveLength(2);
    expect(first!.path.at(-1)).toEqual(second!.path[0]);
    expect(first!.path[0]).toEqual([127, LAT]);
  });

  it('좌표는 소수 6자리로 반올림하고 길이는 단순화 전 줄에서 잰다', () => {
    // 지그재그(±2 m)는 3 m 단순화로 사라지지만 길이는 원래 점으로 잰다
    const zigzag = walkEast(0, 12_000, 10).map((point, index) => ({
      lng: point.lng,
      lat: point.lat + ((index % 2) * 2) / METERS_PER_DEGREE,
    }));
    const { data } = build([zigzag]);
    const decimals = data.sections
      .flatMap((section) => section.path.flat())
      .map((value) => (String(value).split('.')[1] ?? '').length);

    expect(Math.max(...decimals)).toBeLessThanOrEqual(6);
    expect(data.sections[0]!.path.length).toBeLessThan(10);

    const measured = data.sections.reduce((sum, section) => sum + section.lengthKm, 0);

    expect(measured).toBeGreaterThan(12.2);
  });

  it('보고는 공식·잰 거리·차이(%)를 담고 20% 넘는 차이를 경고한다', () => {
    const { report, warnings } = build(
      [walkEast(0, 4700), walkEast(4700, 12_000)],
      [createSection(1, 3), createSection(2, 9)],
    );

    // 비율 위치 3 km, 허용 거리 min(1.5 km, 450 m) — 4.7 km 이음점은 멀다
    expect(report[0]).toMatchObject({
      number: 1,
      officialKm: 3,
      measuredKm: 3,
      diffPercent: 0,
      isWarning: false,
    });

    const skewed = build(
      [walkEast(0, 3500), walkEast(3500, 12_000)],
      [createSection(1, 3), createSection(2, 9)],
    );

    // 3.5 km 이음점(500 m)은 허용 거리 450 m 밖 → 비율
    expect(skewed.report[1]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.RATIO);
    expect(warnings).toEqual([]);

    const long = buildEastWestTrail({
      segments: [walkEast(0, 12_000)],
      sections: [createSection(1, 2), createSection(2, 8)],
      groups: SINGLE_GROUP,
      builtAt: BUILT_AT,
    });

    // 줄 12 km / 공식 10 km — 각 구간이 정확히 20% 길다 (20% 초과만 경고)
    expect(long.report.map((row) => row.measuredKm)).toEqual([2.4, 9.6]);
    expect(long.report.every((row) => !row.isWarning)).toBe(true);
    expect(formatEastWestTrailReport(long.report).length).toBeGreaterThan(2);
  });

  it('20% 넘게 차이 나는 구간은 경고로 표시한다', () => {
    // 줄 12 km, 공식 4·8 km. 이음점 5 km는 허용 거리 600 m 밖 → 앵커로 5 km에서 자른다 (구간 1: 25% 길다)
    const anchor = { lng: 127 + 5000 / METERS_PER_DEGREE_LNG, lat: LAT };
    const { report, warnings } = build(
      [walkEast(0, 12_000)],
      [createSection(1, 4), createSection(2, 8, { startAnchor: anchor })],
    );

    expect(report[0]).toMatchObject({ measuredKm: 5, diffPercent: 25, isWarning: true });
    expect(report[1]!.isWarning).toBe(false);
    expect(warnings.some((warning) => warning.includes('1구간'))).toBe(true);
  });

  it('여러 묶음을 시작 경도 순으로 배정하고 번호 순으로 출력하며 형식 검사를 통과한다', () => {
    const groups: EastWestTrailGroup[] = [
      { firstNumber: 1, lastNumber: 2 },
      { firstNumber: 5, lastNumber: 5 },
    ];
    const east = walkEast(0, 6000, 100, LAT, 128);
    const west = walkEast(0, 12_000);
    const result = buildEastWestTrail({
      segments: [east, west],
      sections: [createSection(5, 6), createSection(1, 4), createSection(2, 8)],
      groups,
      builtAt: BUILT_AT,
    });

    expect(result.data.sections.map((section) => section.number)).toEqual([1, 2, 5]);
    expect(toGeoPoint(result.data.sections[2]!.path[0]!).lng).toBeCloseTo(128, 6);
    expect(result.data).toMatchObject({ version: 1, builtAt: BUILT_AT, referenceDate: '2026-10-01' });
    expect(isEastWestTrailData(result.data)).toBe(true);

    const json = formatEastWestTrailJson(result.data);

    expect(JSON.parse(json)).toEqual(result.data);
    expect(json.split('\n').filter((line) => line.startsWith('{"number"'))).toHaveLength(3);
  });

  it('앞 경계보다 앞에 떨어지는 startAnchor는 경고하고 쓰지 않는다', () => {
    // 경계 1(4 km, 비율) 다음 구간 3의 앵커가 2 km — 앞 경계보다 앞이라 쓰지 않고 비율 8 km에서 자른다
    const anchor = { lng: 127 + 2000 / METERS_PER_DEGREE_LNG, lat: LAT };
    const { data, report, warnings } = buildEastWestTrail({
      segments: [walkEast(0, 12_000, 1000)],
      sections: [createSection(1, 4), createSection(2, 4), createSection(3, 4, { startAnchor: anchor })],
      groups: [{ firstNumber: 1, lastNumber: 3 }],
      builtAt: BUILT_AT,
    });

    expect(data.sections.map((section) => section.lengthKm)).toEqual([4, 4, 4]);
    expect(report[2]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.RATIO);
    expect(warnings.some((warning) => warning.includes('3구간 startAnchor'))).toBe(true);
  });

  it('묶음 첫 구간의 startAnchor는 쓰지 않는다 (경고도 없다)', () => {
    const anchor = { lng: 127 + 1000 / METERS_PER_DEGREE_LNG, lat: LAT };
    const { data, report, warnings } = build(
      [walkEast(0, 12_000, 1000)],
      [createSection(1, 4, { startAnchor: anchor }), createSection(2, 8)],
    );

    expect(data.sections.map((section) => section.lengthKm)).toEqual([4, 8]);
    expect(toGeoPoint(data.sections[0]!.path[0]!).lng).toBeCloseTo(127, 6);
    expect(report[0]!.boundaryMethod).toBe(EastWestTrailBoundaryMethod.LINE_END);
    expect(warnings.some((warning) => warning.includes('startAnchor'))).toBe(false);
  });

  it('묶음마다 첫 구간의 시작 경계는 줄 끝(LINE_END)이다', () => {
    const { report } = buildEastWestTrail({
      segments: [walkEast(0, 6000, 100, LAT, 128), walkEast(0, 12_000)],
      sections: [createSection(1, 4), createSection(2, 8), createSection(5, 6)],
      groups: [
        { firstNumber: 1, lastNumber: 2 },
        { firstNumber: 5, lastNumber: 5 },
      ],
      builtAt: BUILT_AT,
    });

    expect(report.map((row) => [row.number, row.boundaryMethod])).toEqual([
      [1, EastWestTrailBoundaryMethod.LINE_END],
      [2, EastWestTrailBoundaryMethod.RATIO],
      [5, EastWestTrailBoundaryMethod.LINE_END],
    ]);
  });

  it('경계 근처 경로는 원래 줄을 벗어나지 않는다', () => {
    const { data } = build([walkEast(0, 12_000, 250)]);
    const boundary = toGeoPoint(data.sections[1]!.path[0]!);

    expect(computeDistance(boundary, { lng: 127 + 4000 / METERS_PER_DEGREE_LNG, lat: LAT })).toBeLessThan(1);
  });
});
