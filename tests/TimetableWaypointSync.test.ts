import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HikingPace } from '@shared/model/HikingPace';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Mountain } from '@shared/model/Mountain';
import { PackWeight } from '@shared/model/PackWeight';
import type { Trail } from '@shared/model/Trail';
import { TrailKind } from '@shared/model/TrailKind';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import { buildTrailGraph } from '@shared/domain/route/TrailGraph';
import {
  appendStayMinutes,
  createDefaultTimetableSettings,
  removeStayMinutesAt,
  resizeStayMinutes,
  reverseStayMinutes,
} from '@shared/domain/route/TimetableSettingsRules';
import { LoadState } from '@renderer/model/LoadState';
import {
  addWaypointAt,
  clearRoute,
  createRouteFromTrail,
  removeWaypoint,
  reverseRoute,
  undoWaypoint,
} from '@renderer/service/RouteService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useRouteStore } from '@renderer/state/RouteStore';

vi.mock('@renderer/state/ToastStore', () => ({ showToast: vi.fn(), clearToasts: vi.fn() }));
vi.mock('@renderer/service/ElevationSampler', () => ({
  elevationSampler: {
    sampleElevations: vi.fn(async (points: unknown[]) => ({
      elevations: points.map(() => 100),
      missingCount: 0,
    })),
  },
}));
vi.mock('@renderer/map/MapRegistry', () => ({ getMap: vi.fn(() => null) }));

const MOUNTAIN: Mountain = {
  id: 'mt',
  name: '시험산',
  region: '서울',
  elevation: 700,
  summit: { lng: 127.05, lat: 37.65 },
};

const point = (lat: number): GeoPoint => ({ lng: 127.05, lat });

/** 북쪽으로 이어지는 등산로 a1 → a5 (노드 간격 약 111 m) */
const TRAIL: Trail = {
  id: 'way/1',
  kind: TrailKind.PATH,
  points: [point(37.651), point(37.652), point(37.653), point(37.654), point(37.655)],
  nodeIds: ['a1', 'a2', 'a3', 'a4', 'a5'],
};

const GRAPH = buildTrailGraph([TRAIL]);

const NETWORK: TrailNetwork = {
  bounds: { south: 37.6, west: 127.0, north: 37.7, east: 127.1 },
  trails: [TRAIL],
  pois: [],
  fetchedAt: '2026-12-08T00:00:00.000Z',
};

const nodePoint = (nodeId: string): GeoPoint => GRAPH.nodes.get(nodeId)!.point;

const readStay = (): number[] => useRouteStore.getState().timetable.stayMinutes;

const setStay = (stayMinutes: number[]): void => {
  const { timetable, setTimetable } = useRouteStore.getState();

  setTimetable({ ...timetable, stayMinutes });
};

const addNodes = (nodeIds: string[]): void => {
  for (const nodeId of nodeIds) {
    addWaypointAt(nodePoint(nodeId));
  }
};

describe('머묾 배열 동기화 — 순수 함수 (F27-A)', () => {
  it('resizeStayMinutes: 모자라면 0, 남으면 버린다', () => {
    expect(resizeStayMinutes([5, 10], 4)).toEqual([5, 10, 0, 0]);
    expect(resizeStayMinutes([5, 10, 15], 2)).toEqual([5, 10]);
    expect(resizeStayMinutes([], 0)).toEqual([]);
  });

  it('appendStayMinutes: 현재 경유점 수에 맞춘 뒤 0을 더한다', () => {
    expect(appendStayMinutes([0, 20], 2, 1)).toEqual([0, 20, 0]);
    expect(appendStayMinutes([0, 20, 99], 2, 2)).toEqual([0, 20, 0, 0]);
  });

  it('removeStayMinutesAt: 그 자리를 뺀다', () => {
    expect(removeStayMinutesAt([0, 20, 30, 0], 4, 1)).toEqual([0, 30, 0]);
    expect(removeStayMinutesAt([0, 20], 3, 2)).toEqual([0, 20]);
  });

  it('reverseStayMinutes: 경유점 수에 맞춘 뒤 뒤집는다', () => {
    expect(reverseStayMinutes([0, 20, 30, 0], 4)).toEqual([0, 30, 20, 0]);
    expect(reverseStayMinutes([0, 20], 3)).toEqual([0, 20, 0]);
    expect(reverseStayMinutes([5, 20], 3)).toEqual([0, 20, 5]);
  });

  it('입력 배열을 바꾸지 않는다', () => {
    const stay = [0, 20, 30];

    reverseStayMinutes(stay, 3);
    removeStayMinutesAt(stay, 3, 1);
    appendStayMinutes(stay, 3, 1);

    expect(stay).toEqual([0, 20, 30]);
  });
});

describe('경유점 편집과 머묾 배열 동기화 — RouteService (F27-A)', () => {
  beforeEach(() => {
    useExploreStore.getState().resetExplore();
    useRouteStore.getState().resetRoute();
    useExploreStore.getState().setMountain(MOUNTAIN);
    useExploreStore.getState().setNetwork(NETWORK, GRAPH, LoadState.READY);
    useRouteStore.getState().setEditing(true);
  });

  it('경로 초기화 상태의 설정은 기본값이다', () => {
    expect(useRouteStore.getState().timetable).toEqual(createDefaultTimetableSettings(0));
  });

  it('경유점을 추가하면 추가된 자리는 0이고 기존 값은 그 자리에 남는다', () => {
    addNodes(['a1', 'a2', 'a3']);

    expect(readStay()).toEqual([0, 0, 0]);

    setStay([0, 20, 0]);
    addNodes(['a4']);

    expect(readStay()).toEqual([0, 20, 0, 0]);
  });

  it('형상과 머묾 배열은 한 번에 바뀌어 중간 상태(길이 불일치)가 보이지 않는다', () => {
    const mismatches: string[] = [];
    const unsubscribe = useRouteStore.subscribe((state) => {
      if (state.timetable.stayMinutes.length !== state.waypoints.length) {
        mismatches.push(`${state.waypoints.length}/${state.timetable.stayMinutes.length}`);
      }
    });

    addNodes(['a1', 'a2', 'a3', 'a4']);
    setStay([0, 20, 35, 0]);
    reverseRoute();
    removeWaypoint(1);
    createRouteFromTrail(TRAIL.id);
    clearRoute();
    unsubscribe();

    expect(mismatches).toEqual([]);
  });

  it('경유점을 뒤집으면 머묾 배열도 뒤집는다', () => {
    addNodes(['a1', 'a2', 'a3', 'a4']);
    setStay([0, 20, 35, 0]);
    reverseRoute();

    expect(readStay()).toEqual([0, 35, 20, 0]);
    expect(useRouteStore.getState().waypoints.map((waypoint) => waypoint.nodeId)).toEqual([
      'a4',
      'a3',
      'a2',
      'a1',
    ]);
  });

  it('중간 경유점을 지우면 그 자리 값이 빠지고, 뒤 값은 앞으로 당겨진다', () => {
    addNodes(['a1', 'a2', 'a3', 'a4']);
    setStay([0, 20, 35, 0]);
    removeWaypoint(1);

    expect(readStay()).toEqual([0, 35, 0]);
    expect(useRouteStore.getState().waypoints.map((waypoint) => waypoint.nodeId)).toEqual(['a1', 'a3', 'a4']);
  });

  it('처음·마지막 경유점 삭제와 되돌리기도 같은 자리를 뺀다', () => {
    addNodes(['a1', 'a2', 'a3', 'a4', 'a5']);
    setStay([0, 10, 20, 30, 0]);
    removeWaypoint(0);

    expect(readStay()).toEqual([10, 20, 30, 0]);

    undoWaypoint();

    expect(readStay()).toEqual([10, 20, 30]);
  });

  it('전체 초기화는 머묾 배열을 비우고 페이스·짐·휴식은 그대로 둔다', () => {
    addNodes(['a1', 'a2', 'a3']);
    useRouteStore.getState().setTimetable({
      pace: HikingPace.SLOW,
      pack: PackWeight.HEAVY,
      restMinutesPerHour: 15,
      stayMinutes: [0, 20, 0],
    });
    clearRoute();

    expect(useRouteStore.getState().timetable).toEqual({
      pace: HikingPace.SLOW,
      pack: PackWeight.HEAVY,
      restMinutesPerHour: 15,
      stayMinutes: [],
      overnights: [],
    });
  });

  it('등산로로 새 경로를 만들면 두 자리가 0으로 생긴다 (F26)', () => {
    createRouteFromTrail(TRAIL.id);

    expect(useRouteStore.getState().waypoints).toHaveLength(2);
    expect(readStay()).toEqual([0, 0]);
  });

  it('등산로를 이어 붙이면 늘어난 경유점 수만큼 0을 더한다 (F26)', () => {
    addNodes(['a2', 'a3']);
    setStay([0, 25]);
    createRouteFromTrail(TRAIL.id);

    const { waypoints } = useRouteStore.getState();

    expect(readStay()).toHaveLength(waypoints.length);
    expect(readStay().slice(0, 2)).toEqual([0, 25]);
    expect(
      readStay()
        .slice(2)
        .every((minutes) => minutes === 0),
    ).toBe(true);
  });

  it('경로 상태를 리셋(resetRoute)하면 설정이 기본값으로 돌아간다', () => {
    addNodes(['a1', 'a2']);
    useRouteStore.getState().setTimetable({
      pace: HikingPace.FAST,
      pack: PackWeight.MEDIUM,
      restMinutesPerHour: 5,
      stayMinutes: [0, 0],
    });
    useRouteStore.getState().resetRoute();

    expect(useRouteStore.getState().timetable).toEqual(createDefaultTimetableSettings(0));
  });
});
