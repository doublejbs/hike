import { describe, expect, it } from 'vitest';
import { HikingPace } from '@shared/model/HikingPace';
import { PackWeight } from '@shared/model/PackWeight';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import { EMPTY_TIMETABLE, buildTimetable, interpolateTimetableElapsed } from '@shared/domain/route/Timetable';
import {
  DEFAULT_REST_MINUTES_PER_HOUR,
  PACE_MULTIPLIERS,
  PACK_MULTIPLIERS,
  createDefaultTimetableSettings,
  normalizeTimetableSettings,
} from '@shared/domain/route/TimetableSettingsRules';

const DEPARTURE = '2026-05-01T00:00:00.000Z';
const DEPARTURE_MS = Date.parse(DEPARTURE);
const MINUTE_MS = 60_000;

const settingsOf = (overrides: Partial<TimetableSettings>, waypointCount: number): TimetableSettings => ({
  ...createDefaultTimetableSettings(waypointCount),
  ...overrides,
});

/** 출발 기준 분 단위 반올림 시각 */
const roundedIso = (elapsedSeconds: number): string =>
  new Date(Math.round((DEPARTURE_MS + elapsedSeconds * 1000) / MINUTE_MS) * MINUTE_MS).toISOString();

describe('산행 시간표 설정 — 기본값 (F27-A)', () => {
  it('기본값: 보통 페이스·가벼운 짐·시간당 10분 휴식·머묾 0', () => {
    expect(createDefaultTimetableSettings(3)).toEqual({
      pace: HikingPace.NORMAL,
      pack: PackWeight.LIGHT,
      restMinutesPerHour: 10,
      stayMinutes: [0, 0, 0],
      overnights: [null, null, null],
    });
    expect(DEFAULT_REST_MINUTES_PER_HOUR).toBe(10);
    expect(createDefaultTimetableSettings(0).stayMinutes).toEqual([]);
  });

  it('배율: 페이스 느림 1.3·보통 1.0·빠름 0.8, 짐 가벼움 1.0·보통 1.1·무거움 1.25', () => {
    expect(PACE_MULTIPLIERS).toEqual({
      [HikingPace.SLOW]: 1.3,
      [HikingPace.NORMAL]: 1,
      [HikingPace.FAST]: 0.8,
    });
    expect(PACK_MULTIPLIERS).toEqual({
      [PackWeight.LIGHT]: 1,
      [PackWeight.MEDIUM]: 1.1,
      [PackWeight.HEAVY]: 1.25,
    });
  });
});

describe('normalizeTimetableSettings — 정규화 (F27-A)', () => {
  it('설정이 없거나 객체가 아니면 기본값', () => {
    for (const value of [undefined, null, 'NORMAL', 3, []]) {
      expect(normalizeTimetableSettings(value, 2)).toEqual(createDefaultTimetableSettings(2));
    }
  });

  it('모르는 enum 값·범위 밖 값은 기본값으로 바꾼다', () => {
    expect(
      normalizeTimetableSettings(
        { pace: 'RUN', pack: 'TON', restMinutesPerHour: 31, stayMinutes: [0, 0] },
        2,
      ),
    ).toEqual(createDefaultTimetableSettings(2));

    for (const rest of [-1, 10.5, '10', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(normalizeTimetableSettings({ restMinutesPerHour: rest }, 1).restMinutesPerHour).toBe(10);
    }

    expect(normalizeTimetableSettings({ restMinutesPerHour: 0 }, 1).restMinutesPerHour).toBe(0);
    expect(normalizeTimetableSettings({ restMinutesPerHour: 30 }, 1).restMinutesPerHour).toBe(30);
  });

  it('경유점 수가 음수·NaN·무한대·소수여도 예외 없이 0 이상 정수 길이로 맞춘다', () => {
    for (const waypointCount of [-1, -100, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      expect(normalizeTimetableSettings({ stayMinutes: [5, 10] }, waypointCount).stayMinutes).toEqual([]);
      expect(createDefaultTimetableSettings(waypointCount).stayMinutes).toEqual([]);
    }

    expect(normalizeTimetableSettings({ stayMinutes: [5, 10, 15] }, 2.7).stayMinutes).toEqual([5, 10]);
  });

  it('알맞은 값은 그대로 둔다', () => {
    const settings = {
      pace: HikingPace.FAST,
      pack: PackWeight.HEAVY,
      restMinutesPerHour: 15,
      stayMinutes: [0, 600, 0],
      overnights: [null, '06:30', null],
    };

    expect(normalizeTimetableSettings(settings, 3)).toEqual(settings);
  });

  it('머묾 배열: 범위 밖·정수가 아닌 칸은 0, 모자란 자리는 0, 남는 자리는 버린다', () => {
    expect(normalizeTimetableSettings({ stayMinutes: [5, -1, 601, 3.5, '7', 20] }, 4).stayMinutes).toEqual([
      5, 0, 0, 0,
    ]);
    expect(normalizeTimetableSettings({ stayMinutes: [10] }, 3).stayMinutes).toEqual([10, 0, 0]);
    expect(normalizeTimetableSettings({ stayMinutes: 'x' }, 2).stayMinutes).toEqual([0, 0]);
  });

  it('정규화는 입력 배열을 바꾸지 않는다', () => {
    const stayMinutes = [1, 2, 3];

    normalizeTimetableSettings({ stayMinutes }, 2);

    expect(stayMinutes).toEqual([1, 2, 3]);
  });
});

describe('buildTimetable — 계산 (F27-B)', () => {
  it('기본 설정: 이동 시간 그대로 + 시간당 10분 휴식', () => {
    const timetable = buildTimetable({
      legs: [{ durationSeconds: 3600, distance: 3000 }],
      departure: DEPARTURE,
      settings: createDefaultTimetableSettings(2),
    });

    expect(timetable.totals).toEqual({
      movingSeconds: 3600,
      restSeconds: 600,
      staySeconds: 0,
      activeSeconds: 4200,
      elapsedSeconds: 4200,
    });
    expect(timetable.rows).toEqual([
      {
        index: 0,
        arrival: null,
        stayMinutes: 0,
        departure: DEPARTURE,
        cumulativeDistance: 0,
        elapsedSeconds: 0,
        departureElapsedSeconds: 0,
        day: 1,
        isOvernight: false,
      },
      {
        index: 1,
        arrival: '2026-05-01T01:10:00.000Z',
        stayMinutes: 0,
        departure: null,
        cumulativeDistance: 3000,
        elapsedSeconds: 4200,
        departureElapsedSeconds: null,
        day: 1,
        isOvernight: false,
      },
    ]);
  });

  it('페이스·짐 배율을 곱하고, 휴식은 구간 이동 시간에 비례하며, 머묾은 중간 경유점 출발에 더한다', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: 3600, distance: 3000 },
        { durationSeconds: 1800, distance: 1500 },
      ],
      departure: DEPARTURE,
      settings: settingsOf({ pace: HikingPace.SLOW, pack: PackWeight.HEAVY, stayMinutes: [0, 15, 0] }, 3),
    });
    // 3600 × 1.3 × 1.25 = 5850초, 휴식 5850/3600 × 10분 = 975초
    const firstArrival = 5850 + 975;
    const secondDeparture = firstArrival + 15 * 60;
    // 1800 × 1.625 = 2925초, 휴식 487.5초
    const secondArrival = secondDeparture + 2925 + 487.5;

    expect(timetable.totals).toEqual({
      movingSeconds: 8775,
      restSeconds: 1462.5,
      staySeconds: 900,
      activeSeconds: secondArrival,
      elapsedSeconds: secondArrival,
    });
    // 6825초 = 1:53:45 → 01:54, 7725초 = 2:08:45 → 02:09 (분 단위 반올림)
    expect(timetable.rows[1]).toEqual({
      index: 1,
      arrival: '2026-05-01T01:54:00.000Z',
      stayMinutes: 15,
      departure: '2026-05-01T02:09:00.000Z',
      cumulativeDistance: 3000,
      elapsedSeconds: firstArrival,
      departureElapsedSeconds: secondDeparture,
      day: 1,
      isOvernight: false,
    });
    // 11137.5초 = 3:05:37.5 → 03:06
    expect(timetable.rows[2]?.arrival).toBe('2026-05-01T03:06:00.000Z');
    expect(timetable.rows[2]?.arrival).toBe(roundedIso(secondArrival));
    expect(timetable.rows[2]?.cumulativeDistance).toBe(4500);
  });

  it('빠른 페이스·보통 짐 배율', () => {
    const timetable = buildTimetable({
      legs: [{ durationSeconds: 1000, distance: 800 }],
      departure: DEPARTURE,
      settings: settingsOf({ pace: HikingPace.FAST, pack: PackWeight.MEDIUM, restMinutesPerHour: 0 }, 2),
    });

    expect(timetable.totals.movingSeconds).toBeCloseTo(880, 6);
    expect(timetable.totals.restSeconds).toBe(0);
  });

  it('휴식은 구간 경계에서 끊기지 않는다 — 한 구간 90분과 45분 두 구간의 휴식이 같다', () => {
    const single = buildTimetable({
      legs: [{ durationSeconds: 5400, distance: 4000 }],
      departure: DEPARTURE,
      settings: createDefaultTimetableSettings(2),
    });
    const split = buildTimetable({
      legs: [
        { durationSeconds: 2700, distance: 2000 },
        { durationSeconds: 2700, distance: 2000 },
      ],
      departure: DEPARTURE,
      settings: createDefaultTimetableSettings(3),
    });

    expect(single.totals.restSeconds).toBe(900);
    expect(split.totals.restSeconds).toBe(900);
    expect(split.totals.activeSeconds).toBe(single.totals.activeSeconds);
  });

  it('출발점·도착점의 머무는 시간은 쓰지 않는다', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: 600, distance: 500 },
        { durationSeconds: 600, distance: 500 },
      ],
      departure: DEPARTURE,
      settings: settingsOf({ restMinutesPerHour: 0, stayMinutes: [30, 0, 45] }, 3),
    });

    expect(timetable.totals.staySeconds).toBe(0);
    expect(timetable.totals.activeSeconds).toBe(1200);
    expect(timetable.rows[0]?.stayMinutes).toBe(0);
    expect(timetable.rows[2]?.stayMinutes).toBe(0);
  });

  it('머묾 배열 길이가 경유점 수와 달라도 정규화해 계산한다', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: 600, distance: 500 },
        { durationSeconds: 600, distance: 500 },
        { durationSeconds: 600, distance: 500 },
      ],
      departure: DEPARTURE,
      settings: settingsOf({ restMinutesPerHour: 0, stayMinutes: [0, 10] }, 2),
    });

    expect(timetable.rows.map((row) => row.stayMinutes)).toEqual([0, 10, 0, 0]);
    expect(timetable.totals.staySeconds).toBe(600);
  });

  it('표시 시각은 분 단위로 반올림한다 (계산 값은 연속)', () => {
    const timetable = buildTimetable({
      legs: [{ durationSeconds: 89, distance: 100 }],
      departure: DEPARTURE,
      settings: settingsOf({ restMinutesPerHour: 0 }, 2),
    });

    expect(timetable.rows[1]?.arrival).toBe('2026-05-01T00:01:00.000Z');
    expect(timetable.rows[1]?.elapsedSeconds).toBe(89);
  });

  it('구간이 없으면 빈 결과', () => {
    expect(
      buildTimetable({ legs: [], departure: DEPARTURE, settings: createDefaultTimetableSettings(1) }),
    ).toEqual(EMPTY_TIMETABLE);
    expect(EMPTY_TIMETABLE).toEqual({
      rows: [],
      days: [],
      totals: { movingSeconds: 0, restSeconds: 0, staySeconds: 0, activeSeconds: 0, elapsedSeconds: 0 },
    });
  });

  it('출발 시각이 유효한 날짜가 아니면 빈 결과', () => {
    for (const departure of ['not a date', '', '+999999-01-01T00:00:00.000Z']) {
      expect(
        buildTimetable({
          legs: [{ durationSeconds: 600, distance: 500 }],
          departure,
          settings: createDefaultTimetableSettings(2),
        }),
      ).toEqual(EMPTY_TIMETABLE);
    }
  });

  it('출발 + 전체 경과가 Date 범위를 넘으면 예외 없이 빈 결과', () => {
    const run = (departure: string) =>
      buildTimetable({
        legs: [{ durationSeconds: 3600, distance: 500 }],
        departure,
        settings: createDefaultTimetableSettings(2),
      });

    expect(() => run('+275760-09-13T00:00:00.000Z')).not.toThrow();
    expect(run('+275760-09-13T00:00:00.000Z')).toEqual(EMPTY_TIMETABLE);
    // 범위 끝보다 2시간 앞이면 (1시간 + 휴식 10분) 계산된다
    expect(run('+275760-09-12T22:00:00.000Z').rows[1]?.arrival).toBe('+275760-09-12T23:10:00.000Z');
  });

  it('구간 시간이 유한하지 않거나 음수면 빈 결과', () => {
    for (const durationSeconds of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      expect(
        buildTimetable({
          legs: [{ durationSeconds, distance: 500 }],
          departure: DEPARTURE,
          settings: createDefaultTimetableSettings(2),
        }),
      ).toEqual(EMPTY_TIMETABLE);
    }
  });
});

describe('interpolateTimetableElapsed — 구간 안 경과 (가상 등산 HUD)', () => {
  const timetable = buildTimetable({
    legs: [
      { durationSeconds: 600, distance: 500 },
      { durationSeconds: 1200, distance: 1000 },
    ],
    departure: DEPARTURE,
    settings: settingsOf({ restMinutesPerHour: 0, stayMinutes: [0, 10, 0] }, 3),
  });

  it('구간 시작은 그 경유점 출발, 끝은 다음 경유점 도착, 사이는 비례', () => {
    expect(interpolateTimetableElapsed(timetable, 0, 0)).toBe(0);
    expect(interpolateTimetableElapsed(timetable, 0, 1)).toBe(600);
    expect(interpolateTimetableElapsed(timetable, 1, 0)).toBe(1200);
    expect(interpolateTimetableElapsed(timetable, 1, 0.5)).toBe(1800);
    expect(interpolateTimetableElapsed(timetable, 1, 1)).toBe(2400);
  });

  it('범위 밖 구간·비율은 잘라 쓰고, 빈 시간표면 null', () => {
    expect(interpolateTimetableElapsed(timetable, 5, 2)).toBe(2400);
    expect(interpolateTimetableElapsed(timetable, -1, -1)).toBe(0);
    expect(interpolateTimetableElapsed(EMPTY_TIMETABLE, 0, 0.5)).toBeNull();
  });
});
