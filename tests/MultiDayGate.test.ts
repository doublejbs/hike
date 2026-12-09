import { beforeEach, describe, expect, it } from 'vitest';
import { canUseFeature, resolveEntitlement } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { HikingPace } from '@shared/model/HikingPace';
import type { Mountain } from '@shared/model/Mountain';
import { PackWeight } from '@shared/model/PackWeight';
import type { RouteStats } from '@shared/model/RouteStats';
import type { TimetableDay } from '@shared/model/Timetable';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import { computeDaySunsetChecks } from '@shared/domain/route/TimetableDaylight';
import { LoadState } from '@renderer/model/LoadState';
import { PLUS_SUMMARY_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { selectCanUseFeature, useSubscriptionStore } from '@renderer/state/SubscriptionStore';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS } from '@renderer/ui/billing/SubscriptionDisplay';
import type { RouteScheduleInput } from '@renderer/util/RouteSchedule';
import {
  buildScheduleTimetable,
  computeRouteSchedule,
  isMultiDayTimetable,
} from '@renderer/util/RouteSchedule';
import {
  describeDaySunsetDetail,
  describeDaySunsetWarning,
  describeDaylightDurationNote,
  describeLatestDepartureBasis,
  describeLatestDepartureImpossibleDetail,
  describeOvernightLockLabel,
  formatDayHeader,
  formatTripDays,
  groupTimetableRowsByDay,
} from '@renderer/util/TimetableDisplay';

const MOUNTAIN: Mountain = {
  id: 'bukhan',
  name: '북한산',
  region: '서울',
  elevation: 836,
  summit: { lng: 126.98, lat: 37.66 },
};
/** 2026-06-21 06:00 KST */
const DEPARTURE = '2026-06-20T21:00:00.000Z';
const NOW_MS = Date.parse('2026-12-09T03:00:00.000Z');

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

/** 1시간 구간 두 개, 가운데 경유점에서 숙박 (머묾 30분은 숙박이라 쓰지 않는다) */
const SETTINGS: TimetableSettings = {
  pace: HikingPace.NORMAL,
  pack: PackWeight.LIGHT,
  restMinutesPerHour: 0,
  stayMinutes: [0, 30, 0],
  overnights: [null, '07:00', null],
};

const inputOf = (overrides: Partial<RouteScheduleInput>): RouteScheduleInput => ({
  mountain: MOUNTAIN,
  stats: legOf(7200, 6000),
  legStats: [legOf(3600, 3000), legOf(3600, 3000)],
  waypointCount: 3,
  analysisState: LoadState.READY,
  departure: DEPARTURE,
  settings: SETTINGS,
  isTimetableAvailable: true,
  isMultiDayAvailable: true,
  ...overrides,
});

const dayOf = (overrides: Partial<TimetableDay>): TimetableDay => ({
  day: 1,
  startIndex: 0,
  endIndex: 1,
  departure: DEPARTURE,
  arrival: DEPARTURE,
  distance: 0,
  movingSeconds: 0,
  restSeconds: 0,
  staySeconds: 0,
  totalSeconds: 0,
  ...overrides,
});

describe('PaidFeature.MULTI_DAY — Plus 잠금 (F30-D)', () => {
  beforeEach(() => {
    useSubscriptionStore.getState().reset();
  });

  it('구독자·베타 개방에만 열리고, 무료·미로드는 잠긴다', () => {
    expect(PaidFeature.MULTI_DAY).toBe('MULTI_DAY');
    expect(canUseFeature(resolveEntitlement(null, NOW_MS, false), PaidFeature.MULTI_DAY)).toBe(false);
    expect(canUseFeature(resolveEntitlement(null, NOW_MS, true), PaidFeature.MULTI_DAY)).toBe(true);
    expect(selectCanUseFeature(PaidFeature.MULTI_DAY)(useSubscriptionStore.getState())).toBe(false);

    useSubscriptionStore.getState().setLoaded(null, NOW_MS, true);

    expect(selectCanUseFeature(PaidFeature.MULTI_DAY)(useSubscriptionStore.getState())).toBe(true);
  });

  it('잠금 라벨·설명·Plus 요약에 들어간다', () => {
    expect(PAID_FEATURE_LABELS[PaidFeature.MULTI_DAY]).toBe('다일 산행 계획');
    expect(PAID_FEATURE_DESCRIPTIONS[PaidFeature.MULTI_DAY]).toContain('Trail Studio Plus');
    expect(PLUS_SUMMARY_MESSAGE).toContain('다일 산행 계획');
  });

  it('잠겼으면 저장된 숙박을 계산에 쓰지 않는다 (설정은 그대로)', () => {
    const input = inputOf({ isMultiDayAvailable: false });
    const timetable = buildScheduleTimetable(input);

    expect(timetable?.days).toHaveLength(1);
    expect(timetable?.rows.map((row) => row.isOvernight)).toEqual([false, false, false]);
    // 숙박이 아니므로 가운데 경유점 머묾 30분을 쓴다
    expect(timetable?.totals.activeSeconds).toBe(9000);
    expect(input.settings.overnights).toEqual([null, '07:00', null]);
  });

  it('열렸으면 숙박 지점에서 일정이 끊긴다', () => {
    const timetable = buildScheduleTimetable(inputOf({}));

    expect(isMultiDayTimetable(timetable)).toBe(true);
    expect(timetable?.days.map((day) => day.totalSeconds)).toEqual([3600, 3600]);
    expect(timetable?.totals.activeSeconds).toBe(7200);
  });
});

describe('일조 카드·늦어도 출발·기상 시간대 — 1일차 기준 (F30-B)', () => {
  it('숙박이 있으면 일조 소요는 1일차 소요, 일차별 일몰 확인을 함께 낸다', () => {
    const schedule = computeRouteSchedule(inputOf({}));

    expect(schedule.durationSeconds).toBe(3600);
    expect((Date.parse(schedule.daylight?.arrival ?? '') - Date.parse(DEPARTURE)) / 1000).toBe(3600);
    expect(schedule.latestDeparture?.canFinishInDaylight).toBe(true);
    expect(schedule.daySunsets).toHaveLength(2);
    // 1일차는 06:00 KST 출발·07:00 KST 도착 (2일차 출발 시각은 실행 환경 로컬 07:00이라 시간대마다 다르다)
    expect(schedule.daySunsets[0]).toMatchObject({ day: 1, arrivesAfterSunset: false });
    expect(schedule.daySunsets[1]?.day).toBe(2);
  });

  it('숙박이 없거나 잠겼으면 전체 소요를 쓰고 일차별 일몰 확인은 없다', () => {
    const locked = computeRouteSchedule(inputOf({ isMultiDayAvailable: false }));
    const none = computeRouteSchedule(inputOf({ settings: { ...SETTINGS, overnights: [null, null, null] } }));

    expect(locked.durationSeconds).toBe(9000);
    expect(locked.daySunsets).toEqual([]);
    expect(none.durationSeconds).toBe(9000);
    expect(none.daySunsets).toEqual([]);
  });
});

describe('computeDaySunsetChecks — 일차별 일몰 판정 (F30-B)', () => {
  it('그 날 도착이 일몰보다 늦으면 경고, 이르면 여유(분)를 낸다', () => {
    const [morning, evening] = computeDaySunsetChecks(
      [
        // 06:00 KST 출발, 4시간
        dayOf({ day: 1, departure: '2026-06-20T21:00:00.000Z', totalSeconds: 4 * 3600 }),
        // 15:00 KST 출발, 6시간 → 21:00 KST 도착 (하지 서울 일몰은 19시 대)
        dayOf({ day: 2, departure: '2026-06-21T06:00:00.000Z', totalSeconds: 6 * 3600 }),
      ],
      MOUNTAIN.summit,
    );

    expect(morning).toMatchObject({ day: 1, arrivesAfterSunset: false });
    expect(morning!.marginMinutes).toBeGreaterThan(0);
    expect(evening).toMatchObject({ day: 2, arrivesAfterSunset: true });
    expect(evening!.marginMinutes).toBeLessThan(0);
    expect(Date.parse(evening!.sunset)).toBeLessThan(Date.parse('2026-06-21T12:00:00.000Z'));
  });

  it('일몰을 구할 수 없는 날은 null', () => {
    expect(
      computeDaySunsetChecks(
        [dayOf({ departure: 'x' }), dayOf({ departure: '+275760-09-13T00:00:00.000Z', totalSeconds: 3600 })],
        MOUNTAIN.summit,
      ),
    ).toEqual([null, null]);
  });
});

describe('다일 산행 표시 문구 (F30-C)', () => {
  it('일차 머리 행·일수', () => {
    expect(formatDayHeader(dayOf({ day: 1, distance: 8200, totalSeconds: 18600 }))).toBe(
      '1일차 · 8.20 km · 5h 10m',
    );
    expect(formatDayHeader(dayOf({ day: 2, distance: 12400, totalSeconds: 2700 }))).toBe(
      '2일차 · 12.4 km · 45m',
    );
    expect(formatTripDays(3)).toBe('3일');
  });

  it('일몰 후 도착 경고', () => {
    const late = {
      day: 2,
      sunset: new Date(2026, 5, 21, 19, 57).toISOString(),
      arrivesAfterSunset: true,
      marginMinutes: -40,
    };

    expect(describeDaySunsetWarning(late)).toBe('일몰 후 도착');
    expect(describeDaySunsetDetail(late)).toBe('일몰 19:57보다 40m 늦게 도착합니다');
    expect(describeDaySunsetWarning({ ...late, arrivesAfterSunset: false, marginMinutes: 30 })).toBeNull();
    expect(describeDaySunsetDetail(null)).toBeNull();
  });

  it('늦어도 출발·일조 카드는 숙박이 있으면 1일차 기준임을 밝힌다 (없으면 기존 문구 그대로)', () => {
    expect(describeLatestDepartureBasis(false)).toBe('일몰 30분 전 도착 기준');
    expect(describeLatestDepartureBasis(true)).toBe('1일차 기준 · 일몰 30분 전 도착 기준');
    expect(describeLatestDepartureImpossibleDetail(true)).toBe(
      '1일차 기준: 일몰 30분 전까지 마치려면 일출 전에 출발해야 합니다. 경로를 나누거나 머무는 시간을 줄여 보세요.',
    );
    expect(describeLatestDepartureImpossibleDetail(false)).toBe(
      '일몰 30분 전까지 마치려면 일출 전에 출발해야 합니다. 경로를 나누거나 머무는 시간을 줄여 보세요.',
    );
    expect(describeDaylightDurationNote(false, false)).toBeNull();
    expect(describeDaylightDurationNote(true, false)).toBe('휴식·머묾 포함');
    expect(describeDaylightDurationNote(true, true)).toBe('1일차 기준 · 휴식·머묾 포함');
  });

  it('숙박 잠금 안내', () => {
    expect(describeOvernightLockLabel('구독 화면 열기')).toBe(
      '다일 산행 계획은 Plus 기능입니다 — 구독 화면 열기',
    );
  });

  it('행을 도착 일차별로 묶는다 — 하루면 머리 행 없는 한 묶음', () => {
    const rows = [
      { index: 0, day: 1 },
      { index: 1, day: 1 },
      { index: 2, day: 2 },
    ];
    const days = [
      dayOf({ day: 1, distance: 3000, totalSeconds: 3600 }),
      dayOf({ day: 2, startIndex: 1, endIndex: 2, distance: 1500, totalSeconds: 1800 }),
    ];
    const late = {
      day: 2,
      sunset: new Date(2026, 5, 21, 19, 57).toISOString(),
      arrivesAfterSunset: true,
      marginMinutes: -5,
    };

    expect(groupTimetableRowsByDay(rows, days, [null, late])).toEqual([
      {
        day: 1,
        header: '1일차 · 3.00 km · 1h 00m',
        sunsetWarning: null,
        sunsetDetail: null,
        rows: rows.slice(0, 2),
      },
      {
        day: 2,
        header: '2일차 · 1.50 km · 30m',
        sunsetWarning: '일몰 후 도착',
        sunsetDetail: '일몰 19:57보다 5m 늦게 도착합니다',
        rows: rows.slice(2),
      },
    ]);
    expect(groupTimetableRowsByDay(rows.slice(0, 2), days.slice(0, 1), [])).toEqual([
      { day: 1, header: null, sunsetWarning: null, sunsetDetail: null, rows: rows.slice(0, 2) },
    ]);
    expect(groupTimetableRowsByDay([], [], [])).toEqual([]);
  });
});
