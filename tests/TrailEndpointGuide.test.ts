import { describe, expect, it } from 'vitest';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import { computeDistance } from '@shared/domain/geo/GeoMath';
import { buildTrailEndpointFeatures } from '@renderer/map/FeatureBuilders';
import { TrailEndpoint } from '@renderer/map/TrailEndpoint';
import { LoadState } from '@renderer/model/LoadState';
import { ObjectType } from '@renderer/model/ObjectType';
import { TRAIL_END_PLACE_METERS, describeObject } from '@renderer/service/ObjectModel';
import { formatDistance } from '@renderer/util/Format';

type ObjectContextInput = Parameters<typeof describeObject>[1];

const point = (lat: number, lng = 127.05): GeoPoint => ({ lng, lat });

/** 고른 등산로: s → m1 → m2 → e (북쪽으로 약 330 m) */
const TRAIL: Trail = {
  id: 'way/1',
  name: '능선길',
  kind: TrailKind.PATH,
  points: [point(37.65), point(37.651), point(37.652), point(37.653)],
  nodeIds: ['s', 'm1', 'm2', 'e'],
};

const START_LINK: Trail = { id: 'way/2', kind: TrailKind.PATH, points: [point(37.649), point(37.65)], nodeIds: ['x1', 's'] };
const END_LINK: Trail = { id: 'way/3', kind: TrailKind.PATH, points: [point(37.653), point(37.654)], nodeIds: ['e', 'x2'] };
const MIDDLE_LINK: Trail = {
  id: 'way/4',
  kind: TrailKind.PATH,
  points: [point(37.651), point(37.651, 127.051)],
  nodeIds: ['m1', 'x3'],
};
const UNRELATED: Trail = { id: 'way/5', kind: TrailKind.PATH, points: [point(37.7), point(37.701)], nodeIds: ['u1', 'u2'] };

/** 시작점 약 111 m 남쪽 봉우리 */
const START_PEAK: Poi = { id: 'node/10', kind: PoiKind.PEAK, name: '남봉', point: point(37.649) };
/** 시작점 약 56 m — 이름 없는 POI는 제외 */
const UNNAMED_NEAR_START: Poi = { id: 'node/11', kind: PoiKind.SHELTER, point: point(37.6495) };
/** 시작점 약 222 m — 더 먼 이름 있는 POI */
const START_FAR_HUT: Poi = { id: 'node/12', kind: PoiKind.HUT, name: '먼 대피소', point: point(37.648) };
/** 끝점 약 445 m — 300 m 밖 */
const END_FAR_PEAK: Poi = { id: 'node/13', kind: PoiKind.PEAK, name: '북봉', point: point(37.657) };

const createContext = (trails: Trail[], pois: Poi[]): ObjectContextInput => ({
  mountain: null,
  mountains: [],
  network: {
    bounds: { west: 126, south: 36, east: 129, north: 38 },
    trails,
    pois,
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

const describeTrail = (trail: Trail, context: ObjectContextInput) =>
  describeObject({ type: ObjectType.TRAIL, id: trail.id }, context);

const findProperty = (description: ReturnType<typeof describeObject>, key: string) =>
  description?.properties.find((property) => property.key === key);

const findGroupIds = (description: ReturnType<typeof describeObject>, title: string): string[] | undefined =>
  description?.linkGroups.find((group) => group.title === title)?.links.map((link) => link.ref.id);

/** ObjectLinksView와 같은 숨김 규칙: 링크가 있거나 안내 문구가 있는 그룹만 보인다 */
const findVisibleGroupTitles = (description: ReturnType<typeof describeObject>): string[] =>
  (description?.linkGroups ?? [])
    .filter((group) => group.links.length > 0 || group.emptyText)
    .map((group) => group.title);

describe('등산로 끝점 근처 지명 (F26)', () => {
  it('300 m 안의 이름 있는 POI 중 가장 가까운 것을 `이름 · 종류 · 거리`로 보여 준다', () => {
    const context = createContext([TRAIL], [START_FAR_HUT, UNNAMED_NEAR_START, START_PEAK, END_FAR_PEAK]);
    const description = describeTrail(TRAIL, context);
    const keys = description?.properties.map((property) => property.key) ?? [];

    expect(TRAIL_END_PLACE_METERS).toBe(300);
    expect(findProperty(description, '시작 지점')?.value).toBe(
      `남봉 · 봉우리 · ${formatDistance(computeDistance(TRAIL.points[0]!, START_PEAK.point))}`,
    );
    expect(keys.indexOf('시작 지점')).toBe(keys.indexOf('길이') + 1);
    expect(keys.indexOf('끝 지점')).toBe(keys.indexOf('길이') + 2);
  });

  it('300 m 안에 이름 있는 POI가 없으면 `이름 있는 지점 없음`이다', () => {
    const context = createContext([TRAIL], [UNNAMED_NEAR_START, END_FAR_PEAK]);
    const description = describeTrail(TRAIL, context);

    expect(findProperty(description, '시작 지점')?.value).toBe('이름 있는 지점 없음');
    expect(findProperty(description, '끝 지점')?.value).toBe('이름 있는 지점 없음');
  });
});

describe('연결 등산로 끝별 분류 (F26)', () => {
  it('시작 쪽·끝 쪽·중간 그룹으로 나누고 무관한 길은 넣지 않는다', () => {
    const context = createContext([TRAIL, START_LINK, END_LINK, MIDDLE_LINK, UNRELATED], []);
    const description = describeTrail(TRAIL, context);

    expect(findGroupIds(description, '시작 쪽 연결 등산로')).toEqual([START_LINK.id]);
    expect(findGroupIds(description, '끝 쪽 연결 등산로')).toEqual([END_LINK.id]);
    expect(findGroupIds(description, '중간에서 갈라지는 등산로')).toEqual([MIDDLE_LINK.id]);
    expect(description?.linkGroups.some((group) => group.title === '연결된 등산로')).toBe(false);
    expect(findProperty(description, '연결 수')?.value).toBe('3');
  });

  it('빈 그룹은 숨긴다 (링크도 안내 문구도 없어 링크 목록이 그리지 않는다)', () => {
    const context = createContext([TRAIL, END_LINK], []);
    const description = describeTrail(TRAIL, context);
    const titles = findVisibleGroupTitles(description);

    expect(titles).toContain('끝 쪽 연결 등산로');
    expect(titles).not.toContain('시작 쪽 연결 등산로');
    expect(titles).not.toContain('중간에서 갈라지는 등산로');
  });

  it('양 끝이 같은 노드(고리)면 시작 쪽에만 넣는다', () => {
    const loop: Trail = {
      id: 'way/6',
      kind: TrailKind.PATH,
      points: [point(37.65), point(37.651), point(37.651, 127.051), point(37.65)],
      nodeIds: ['s', 'm1', 'k1', 's'],
    };
    const context = createContext([loop, START_LINK, MIDDLE_LINK], []);
    const description = describeTrail(loop, context);

    expect(findGroupIds(description, '시작 쪽 연결 등산로')).toEqual([START_LINK.id]);
    expect(findVisibleGroupTitles(description)).not.toContain('끝 쪽 연결 등산로');
    expect(findGroupIds(description, '중간에서 갈라지는 등산로')).toEqual([MIDDLE_LINK.id]);
  });
});

describe('지도 강조선 끝점 표시 (F26)', () => {
  it('첫 점에 시작, 마지막 점에 끝 표시를 만든다', () => {
    const features = buildTrailEndpointFeatures(TRAIL.points);

    expect(features.map((feature) => feature.properties)).toEqual([
      { endpoint: TrailEndpoint.START, label: '시작' },
      { endpoint: TrailEndpoint.END, label: '끝' },
    ]);
    expect(features[0]?.geometry.coordinates).toEqual([TRAIL.points[0]!.lng, TRAIL.points[0]!.lat]);
    expect(features[1]?.geometry.coordinates).toEqual([TRAIL.points[3]!.lng, TRAIL.points[3]!.lat]);
  });

  it('좌표가 2개 미만이면 표시하지 않는다', () => {
    expect(buildTrailEndpointFeatures([TRAIL.points[0]!])).toEqual([]);
  });
});
