import { describe, expect, it } from 'vitest';
import {
  EAST_WEST_TRAIL_VERSION,
  formatEastWestTrailRoute,
  formatEastWestTrailTitle,
  isEastWestTrailData,
  toEastWestTrailMountainId,
} from '@shared/domain/eastwesttrail/EastWestTrail';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';

const createSection = (
  extra: Partial<Record<keyof EastWestTrailSection, unknown>> = {},
): Record<string, unknown> => ({
  number: 1,
  via: ['안면도 자연휴양림', '안면도 수목원', '백사장항'],
  officialKm: 15.9,
  regions: ['태안군'],
  lengthKm: 16.2,
  path: [
    [126.35, 36.5],
    [126.4, 36.55],
  ],
  ...extra,
});

const createData = (sections: unknown = [createSection()], extra: Record<string, unknown> = {}): unknown => ({
  version: EAST_WEST_TRAIL_VERSION,
  builtAt: '2026-12-07T00:00:00.000Z',
  referenceDate: '2026-10-01',
  sections,
  ...extra,
});

describe('EastWestTrail — isEastWestTrailData', () => {
  it('올바른 데이터를 통과시킨다', () => {
    expect(EAST_WEST_TRAIL_VERSION).toBe(1);
    expect(isEastWestTrailData(createData())).toBe(true);
    expect(isEastWestTrailData(createData([createSection(), createSection({ number: 2 })]))).toBe(true);
  });

  it('객체가 아니거나 버전·머리 필드가 틀리면 거부한다', () => {
    expect(isEastWestTrailData(null)).toBe(false);
    expect(isEastWestTrailData([])).toBe(false);
    expect(isEastWestTrailData(createData(undefined, { version: 2 }))).toBe(false);
    expect(isEastWestTrailData(createData(undefined, { builtAt: 1 }))).toBe(false);
    expect(isEastWestTrailData(createData(undefined, { referenceDate: undefined }))).toBe(false);
  });

  it('구간이 없거나 배열이 아니면 거부한다', () => {
    expect(isEastWestTrailData(createData([]))).toBe(false);
    expect(isEastWestTrailData(createData({}))).toBe(false);
    expect(isEastWestTrailData(createData([null]))).toBe(false);
  });

  it('번호는 1–99 정수이고 중복이 없어야 한다', () => {
    expect(isEastWestTrailData(createData([createSection({ number: 0 })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ number: 100 })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ number: 1.5 })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ number: '1' })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ number: 99 })]))).toBe(true);
    expect(isEastWestTrailData(createData([createSection(), createSection()]))).toBe(false);
  });

  it('via는 문자열 2개 이상, regions는 문자열 1개 이상이어야 한다', () => {
    expect(isEastWestTrailData(createData([createSection({ via: ['시작'] })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ via: ['시작', 1] })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ via: '시작' })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ regions: [] })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ regions: [3] })]))).toBe(false);
  });

  it('officialKm·lengthKm는 0보다 큰 유한수여야 한다', () => {
    expect(isEastWestTrailData(createData([createSection({ officialKm: 0 })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ officialKm: -1 })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ lengthKm: Number.POSITIVE_INFINITY })]))).toBe(
      false,
    );
    expect(isEastWestTrailData(createData([createSection({ lengthKm: Number.NaN })]))).toBe(false);
    expect(isEastWestTrailData(createData([createSection({ lengthKm: '1' })]))).toBe(false);
  });

  it('path는 [lng, lat] 점 2개 이상이고 경위도 범위 안이어야 한다', () => {
    expect(isEastWestTrailData(createData([createSection({ path: [[126.3, 36.5]] })]))).toBe(false);
    expect(
      isEastWestTrailData(
        createData([
          createSection({
            path: [
              [181, 36.5],
              [126.4, 36.5],
            ],
          }),
        ]),
      ),
    ).toBe(false);
    expect(
      isEastWestTrailData(
        createData([
          createSection({
            path: [
              [126.3, 91],
              [126.4, 36.5],
            ],
          }),
        ]),
      ),
    ).toBe(false);
    expect(
      isEastWestTrailData(
        createData([
          createSection({
            path: [
              [126.3, 36.5, 10],
              [126.4, 36.5],
            ],
          }),
        ]),
      ),
    ).toBe(false);
    expect(
      isEastWestTrailData(
        createData([
          createSection({
            path: [
              [126.3, Number.NaN],
              [126.4, 36.5],
            ],
          }),
        ]),
      ),
    ).toBe(false);
    expect(
      isEastWestTrailData(createData([createSection({ path: [{ lng: 126.3, lat: 36.5 }, [126.4, 36.5]] })])),
    ).toBe(false);
  });
});

describe('EastWestTrail — 표시 문자열', () => {
  const section = createSection({
    number: 7,
    via: ['삼웅2리마을회관', '보원사지', '용현리'],
  }) as unknown as EastWestTrailSection;

  it('제목은 "동서트레일 N구간"', () => {
    expect(formatEastWestTrailTitle(section)).toBe('동서트레일 7구간');
  });

  it('경로는 첫 지점 → 끝 지점', () => {
    expect(formatEastWestTrailRoute(section)).toBe('삼웅2리마을회관 → 용현리');
  });

  it('임시 산 id는 ewt-<번호>', () => {
    expect(toEastWestTrailMountainId(46)).toBe('ewt-46');
  });
});
