import { beforeEach, describe, expect, it } from 'vitest';
import { canUseFeature, resolveEntitlement } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import type { Mountain } from '@shared/model/Mountain';
import { PackWeight } from '@shared/model/PackWeight';
import type { ProfileSample } from '@shared/model/ProfileSample';
import type { RouteStats } from '@shared/model/RouteStats';
import { HikingPace } from '@shared/model/HikingPace';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import { LoadState } from '@renderer/model/LoadState';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS } from '@renderer/ui/billing/SubscriptionDisplay';
import type { RouteScheduleInput } from '@renderer/util/RouteSchedule';
import {
  buildScheduleTimetable,
  computeFlythroughElapsed,
  computeRouteSchedule,
  resolveRouteElapsed,
} from '@renderer/util/RouteSchedule';

const MOUNTAIN: Mountain = {
  id: 'bukhan',
  name: '북한산',
  region: '서울',
  elevation: 836,
  summit: { lng: 126.98, lat: 37.66 },
};
/** 2026-06-21 06:00 KST */
const DEPARTURE = '2026-06-20T21:00:00.000Z';
/** 구독 판정 기준 시각 (고정) */
const NOW_MS = Date.parse('2026-12-08T03:00:00.000Z');

const legOf = (durationSeconds: number, distance: number): RouteStats => ({
  distance,
  ascent: 0,
  descent: 0,
  maxElevation: 0,
  minElevation: 0,
  averageGrade: 0,
  maxGrade: 0,
  durationSeconds,
});

const LEG_STATS = [legOf(3600, 3000), legOf(3600, 3000)];
const STATS = legOf(7200, 6000);

const SETTINGS: TimetableSettings = {
  pace: HikingPace.SLOW,
  pack: PackWeight.LIGHT,
  restMinutesPerHour: 10,
  stayMinutes: [0, 30, 0],
};

/** SLOW 1.3 → 이동 9360초, 휴식 1560초, 머묾 1800초 */
const TIMETABLE_TOTAL_SECONDS = 9360 + 1560 + 1800;

const inputOf = (overrides: Partial<RouteScheduleInput>): RouteScheduleInput => ({
  mountain: MOUNTAIN,
  stats: STATS,
  legStats: LEG_STATS,
  waypointCount: 3,
  analysisState: LoadState.READY,
  departure: DEPARTURE,
  settings: SETTINGS,
  isTimetableAvailable: true,
  isMultiDayAvailable: true,
  ...overrides,
});

const scheduleFor = (isTimetableAvailable: boolean) => computeRouteSchedule(inputOf({ isTimetableAvailable }));

const arrivalOffsetSeconds = (arrival: string | undefined): number =>
  (Date.parse(arrival ?? '') - Date.parse(DEPARTURE)) / 1000;

describe('PaidFeature.TIMETABLE — Plus 잠금 (F27-E)', () => {
  beforeEach(() => {
    useSubscriptionStore.getState().reset();
  });

  it('구독자·베타 개방에만 열리고, 무료·미로드는 잠긴다', () => {
    const now = NOW_MS;

    expect(PaidFeature.TIMETABLE).toBe('TIMETABLE');
    expect(canUseFeature(resolveEntitlement(null, now, false), PaidFeature.TIMETABLE)).toBe(false);
    expect(canUseFeature(resolveEntitlement(null, now, true), PaidFeature.TIMETABLE)).toBe(true);
    expect(selectCanUseFeature(PaidFeature.TIMETABLE)(useSubscriptionStore.getState())).toBe(false);

    useSubscriptionStore.getState().setLoaded(null, now, false);

    expect(selectCanUseFeature(PaidFeature.TIMETABLE)(useSubscriptionStore.getState())).toBe(false);

    useSubscriptionStore.getState().setLoaded(null, now, true);

    expect(selectCanUseFeature(PaidFeature.TIMETABLE)(useSubscriptionStore.getState())).toBe(true);
  });

  it('잠금 라벨·설명이 있다', () => {
    expect(PAID_FEATURE_LABELS[PaidFeature.TIMETABLE]).toBe('산행 시간표');
    expect(PAID_FEATURE_DESCRIPTIONS[PaidFeature.TIMETABLE]).toContain('Trail Studio Plus');
  });
});

describe('일조 카드·가상 등산 HUD의 소요 시간 (F27-C·E)', () => {
  it('잠김이면 시간표를 계산하지 않고, 일조 카드는 기존 Tobler 시간을 쓴다', () => {
    const schedule = scheduleFor(false);

    expect(schedule.timetable).toBeNull();
    expect(schedule.latestDeparture).toBeNull();
    expect(schedule.durationSeconds).toBe(STATS.durationSeconds);
    expect(arrivalOffsetSeconds(schedule.daylight?.arrival)).toBe(STATS.durationSeconds);
  });

  it('열림이면 일조 카드는 시간표의 전체 소요 시간을 쓴다', () => {
    const schedule = scheduleFor(true);

    expect(schedule.timetable?.totals.activeSeconds).toBeCloseTo(TIMETABLE_TOTAL_SECONDS, 6);
    expect(schedule.durationSeconds).toBeCloseTo(TIMETABLE_TOTAL_SECONDS, 6);
    expect(arrivalOffsetSeconds(schedule.daylight?.arrival)).toBeCloseTo(TIMETABLE_TOTAL_SECONDS, 3);
    expect(schedule.latestDeparture?.canFinishInDaylight).toBe(true);
  });

  it('열림이면 늦어도 출발도 함께 계산한다 (리터럴 기대값)', () => {
    // 일몰 2026-06-21T10:56:59.191Z − 30분 − 12720초(3:32:00) = 06:54:59.191Z → 06:54
    expect(scheduleFor(true).latestDeparture?.latestDeparture).toBe('2026-06-21T06:54:00.000Z');
  });

  it('열림이어도 경유점 수와 구간 수가 맞지 않으면(분석 중) 기존 시간으로 둔다', () => {
    const schedule = computeRouteSchedule(inputOf({ waypointCount: 4 }));

    expect(schedule.timetable).toBeNull();
    expect(schedule.durationSeconds).toBe(STATS.durationSeconds);
  });

  it('뒤집기 직후처럼 경유점 수는 같아도 분석이 끝나지 않았으면 시간표를 만들지 않는다', () => {
    for (const analysisState of [LoadState.LOADING, LoadState.IDLE, LoadState.ERROR]) {
      const schedule = computeRouteSchedule(inputOf({ analysisState }));

      expect(schedule.timetable).toBeNull();
      expect(schedule.latestDeparture).toBeNull();
      expect(schedule.durationSeconds).toBe(STATS.durationSeconds);
      expect(buildScheduleTimetable(inputOf({ analysisState }))).toBeNull();
    }

    expect(buildScheduleTimetable(inputOf({}))?.totals.activeSeconds).toBeCloseTo(TIMETABLE_TOTAL_SECONDS, 6);
    expect(buildScheduleTimetable(inputOf({ isTimetableAvailable: false }))).toBeNull();
  });

  it('출발 시각이 Date 범위 끝이면 예외 없이 시간표·일조 없이 돌려준다', () => {
    const run = () => computeRouteSchedule(inputOf({ departure: '+275760-09-13T00:00:00.000Z' }));

    expect(run).not.toThrow();
    expect(run()).toMatchObject({ timetable: null, daylight: null, latestDeparture: null });
  });

  it('경로·산이 없으면 일조 계획도 없다', () => {
    const schedule = computeRouteSchedule(
      inputOf({ mountain: null, stats: null, legStats: [], waypointCount: 0 }),
    );

    expect(schedule).toEqual({
      timetable: null,
      durationSeconds: 0,
      daylight: null,
      latestDeparture: null,
      daySunsets: [],
    });
  });

  it('가상 등산 HUD: 시간표가 있으면 현재 위치의 경과를 시간표 기준으로 바꾼다', () => {
    // 6 km를 일정한 속도로 걷는 프로파일: 0·3000·6000 m, Tobler 누적 0·3600·7200초
    const profile: ProfileSample[] = [0, 3000, 6000].map((distance) => ({
      distance,
      elevation: 0,
      point: { lng: 127, lat: 37.5 + distance / 1e6 },
    }));
    const times = [0, 3600, 7200];
    const waypointDistances = [0, 3000, 6000];
    const { timetable } = scheduleFor(true);
    const elapsedAt = (distance: number) =>
      computeFlythroughElapsed({ timetable, profile, times, waypointDistances, distance });

    expect(elapsedAt(0)).toBe(0);
    // 첫 구간 끝 = 두 번째 경유점 도착 (이동 4680 + 휴식 780)
    expect(elapsedAt(2999.999)).toBeCloseTo(5460, 0);
    // 두 번째 경유점에서는 머묾 30분 뒤 출발
    expect(elapsedAt(3000)).toBeCloseTo(5460 + 1800, 6);
    expect(elapsedAt(6000)).toBeCloseTo(TIMETABLE_TOTAL_SECONDS, 6);
    expect(
      computeFlythroughElapsed({ timetable: null, profile, times, waypointDistances, distance: 1500 }),
    ).toBeNull();
  });

  it('가상 등산 경과: 길이 0인 구간(같은 자리 경유점)이 있어도 다음 구간 출발로 이어진다', () => {
    const legs = [legOf(3600, 3000), legOf(0, 0), legOf(3600, 3000)];
    const settings: TimetableSettings = {
      pace: HikingPace.NORMAL,
      pack: PackWeight.LIGHT,
      restMinutesPerHour: 0,
      stayMinutes: [0, 10, 20, 0],
    };
    const timetable = buildScheduleTimetable(
      inputOf({ legStats: legs, waypointCount: 4, settings, stats: legOf(7200, 6000) }),
    );
    const profile: ProfileSample[] = [0, 3000, 6000].map((distance) => ({
      distance,
      elevation: 0,
      point: { lng: 127, lat: 37.5 + distance / 1e6 },
    }));
    const times = [0, 3600, 7200];
    const waypointDistances = [0, 3000, 3000, 6000];
    const elapsedAt = (distance: number) =>
      computeFlythroughElapsed({ timetable, profile, times, waypointDistances, distance });

    expect(elapsedAt(1500)).toBe(1800);
    // 같은 자리 두 경유점의 머묾(10분 + 20분)을 모두 지난 뒤 출발
    expect(elapsedAt(3000)).toBe(3600 + 1800);
    expect(elapsedAt(4500)).toBe(3600 + 1800 + 1800);
    expect(elapsedAt(6000)).toBe(9000);
    expect(timetable?.totals.activeSeconds).toBe(9000);
  });

  it('가상 등산 경과: 경유점 거리 배열 길이가 시간표와 다르면 null (기존 Tobler 경과로 폴백)', () => {
    const { timetable } = scheduleFor(true);
    const profile: ProfileSample[] = [0, 6000].map((distance) => ({
      distance,
      elevation: 0,
      point: { lng: 127, lat: 37.5 + distance / 1e6 },
    }));

    for (const waypointDistances of [[0, 6000], [0, 2000, 4000, 6000], []]) {
      expect(
        computeFlythroughElapsed({ timetable, profile, times: [0, 7200], waypointDistances, distance: 3000 }),
      ).toBeNull();
    }
  });

  it('resolveRouteElapsed: 시간표가 있으면 시간표 경과, 없으면 Tobler 경과, 표본이 없으면 null', () => {
    const profile: ProfileSample[] = [0, 3000, 6000].map((distance) => ({
      distance,
      elevation: 0,
      point: { lng: 127, lat: 37.5 + distance / 1e6 },
    }));
    const times = [0, 3600, 7200];
    const waypointDistances = [0, 3000, 6000];
    const { timetable } = scheduleFor(true);

    expect(resolveRouteElapsed({ timetable, profile, times, waypointDistances, distance: 6000 })).toBeCloseTo(
      TIMETABLE_TOTAL_SECONDS,
      6,
    );
    expect(resolveRouteElapsed({ timetable: null, profile, times, waypointDistances, distance: 1500 })).toBe(1800);
    expect(resolveRouteElapsed({ timetable, profile: [], times: [], waypointDistances, distance: 0 })).toBeNull();
  });
});
