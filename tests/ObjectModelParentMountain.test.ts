import { describe, expect, it } from 'vitest';
import { computeDistance } from '@shared/domain/geo/GeoMath';
import type { Mountain } from '@shared/model/Mountain';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import { SacScale } from '@shared/model/SacScale';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { describeObject } from '@renderer/service/ObjectModel';
import { formatDistance } from '@renderer/util/Format';

type ObjectContextInput = Parameters<typeof describeObject>[1];

const BUKHAN: Mountain = {
  id: 'bukhansan',
  name: '북한산',
  elevation: 836,
  region: '서울',
  summit: { lat: 37.66, lng: 126.98 },
};

const NEAR_TRAIL: Trail = {
  id: 'way/100',
  name: '백운대 길',
  kind: TrailKind.PATH,
  sacScale: SacScale.DEMANDING_MOUNTAIN_HIKING,
  points: [
    { lat: 37.65, lng: 126.98 },
    { lat: 37.655, lng: 126.98 },
  ],
  nodeIds: ['1', '2'],
};

const FAR_TRAIL: Trail = {
  id: 'way/200',
  name: '먼 길',
  kind: TrailKind.PATH,
  points: [
    { lat: 36.5, lng: 128.5 },
    { lat: 36.501, lng: 128.5 },
  ],
  nodeIds: ['3', '4'],
};

const NEAR_POI: Poi = {
  id: 'node/10',
  kind: PoiKind.PEAK,
  name: '인수봉',
  point: { lat: 37.662, lng: 126.99 },
};
const FAR_POI: Poi = { id: 'node/20', kind: PoiKind.PEAK, name: '먼 봉', point: { lat: 36.5, lng: 128.5 } };

const createContext = (): ObjectContextInput => ({
  mountain: null,
  mountains: [BUKHAN],
  network: {
    bounds: { west: 126, south: 36, east: 129, north: 38 },
    trails: [NEAR_TRAIL, FAR_TRAIL],
    pois: [NEAR_POI, FAR_POI],
    fetchedAt: '2026-12-08T00:00:00Z',
  },
  waypoints: [],
  profile: [],
  waypointDistances: [],
  stats: null,
  maxSacScale: undefined,
  routeName: '',
  photos: [],
  photosState: LoadState.IDLE,
});

const findProperty = (description: ReturnType<typeof describeObject>, key: string) =>
  description?.properties.find((property) => property.key === key);

describe('describeObject 상위 산 (F25)', () => {
  it('산을 고르지 않아도 등산로의 상위 산 링크·부제목·산 행을 보여 준다', () => {
    const description = describeObject({ type: ObjectType.TRAIL, id: NEAR_TRAIL.id }, createContext());
    const group = description?.linkGroups.find((candidate) => candidate.title === '상위 산');
    const keys = description?.properties.map((property) => property.key) ?? [];

    expect(group?.links[0]?.ref).toEqual({ type: ObjectType.MOUNTAIN, id: BUKHAN.id });
    expect(description?.subtitle).toBe('북한산 · T3 험한 산악');
    expect(findProperty(description, '산')?.value).toBe('북한산');
    expect(keys.indexOf('산')).toBe(keys.indexOf('종류') + 1);
  });

  it('상위 산이 없는 등산로는 그룹을 숨기고 산 행은 —다', () => {
    const description = describeObject({ type: ObjectType.TRAIL, id: FAR_TRAIL.id }, createContext());

    expect(description?.linkGroups.some((group) => group.title === '상위 산')).toBe(false);
    expect(description?.subtitle).toBe('오솔길');
    expect(findProperty(description, '산')?.value).toBe('—');
  });

  it('POI도 상위 산 링크·부제목·산 행·정상까지를 보여 준다', () => {
    const description = describeObject({ type: ObjectType.PEAK, id: NEAR_POI.id }, createContext());
    const keys = description?.properties.map((property) => property.key) ?? [];

    expect(description?.linkGroups[0]?.title).toBe('상위 산');
    expect(description?.subtitle).toBe('북한산 · 봉우리');
    expect(findProperty(description, '산')?.value).toBe('북한산');
    expect(keys.indexOf('산')).toBe(keys.indexOf('종류') + 1);
    expect(findProperty(description, '정상까지')?.value).toBe(
      formatDistance(computeDistance(NEAR_POI.point, BUKHAN.summit)),
    );
  });

  it('상위 산이 없는 POI는 그룹을 숨기고 산 행·정상까지는 —다 (고른 산이 멀어도)', () => {
    const context = { ...createContext(), mountain: BUKHAN };
    const description = describeObject({ type: ObjectType.PEAK, id: FAR_POI.id }, context);

    expect(description?.linkGroups.some((group) => group.title === '상위 산')).toBe(false);
    expect(description?.subtitle).toBe('봉우리');
    expect(findProperty(description, '산')?.value).toBe('—');
    expect(findProperty(description, '정상까지')?.value).toBe('—');
  });
});
