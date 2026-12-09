import { describe, expect, it } from 'vitest';
import { HikingPace } from '@shared/model/HikingPace';
import { PackWeight } from '@shared/model/PackWeight';
import type { TimetableSettings } from '@shared/model/TimetableSettings';
import {
  EMPTY_TIMETABLE,
  buildTimetable,
  computeOvernightDepartureMs,
  interpolateTimetableElapsed,
} from '@shared/domain/route/Timetable';
import {
  DEFAULT_OVERNIGHT_DEPARTURE,
  createDefaultTimetableSettings,
  isOvernightTime,
  normalizeTimetableSettings,
  parseOvernightTime,
  setOvernightAt,
} from '@shared/domain/route/TimetableSettingsRules';

/** 로컬 시각 ISO (시간표는 실행 환경 로컬 날짜로 다음 날을 정한다 — 시간대와 관계없이 같은 결과) */
const localIso = (month: number, day: number, hours: number, minutes: number): string =>
  new Date(2026, month - 1, day, hours, minutes).toISOString();

const HOUR = 3600;

const settingsOf = (overrides: Partial<TimetableSettings>, waypointCount: number): TimetableSettings => ({
  ...createDefaultTimetableSettings(waypointCount),
  restMinutesPerHour: 0,
  ...overrides,
});

describe('숙박 설정 — 형식·정규화 (F30-A)', () => {
  it('기본 다음 날 출발 시각은 07:00', () => {
    expect(DEFAULT_OVERNIGHT_DEPARTURE).toBe('07:00');
  });

  it('"HH:mm"(시 0–23, 분 0–59)만 숙박 시각으로 본다', () => {
    for (const value of ['00:00', '07:00', '23:59', '12:30']) {
      expect(isOvernightTime(value)).toBe(true);
    }

    for (const value of ['7:00', '24:00', '12:60', '07:00:00', '0700', '', ' 07:00', 700, null, undefined]) {
      expect(isOvernightTime(value)).toBe(false);
    }

    expect(parseOvernightTime('06:45')).toEqual({ hours: 6, minutes: 45 });
    expect(parseOvernightTime('25:00')).toBeNull();
  });

  it('옛 계획(필드 없음)은 모두 null', () => {
    expect(normalizeTimetableSettings({ stayMinutes: [0, 10, 0] }, 3).overnights).toEqual([null, null, null]);
    expect(createDefaultTimetableSettings(2).overnights).toEqual([null, null]);
  });

  it('형식이 맞지 않거나 범위 밖이면 null, 길이는 경유점 수에 맞추고 첫·마지막 자리는 null', () => {
    expect(
      normalizeTimetableSettings({ overnights: ['06:00', '07:30', '24:00', 5, '05:15', '08:00', '09:00'] }, 6)
        .overnights,
    ).toEqual([null, '07:30', null, null, '05:15', null]);
    expect(normalizeTimetableSettings({ overnights: [null, '06:00'] }, 4).overnights).toEqual([
      null,
      '06:00',
      null,
      null,
    ]);
    expect(normalizeTimetableSettings({ overnights: 'x' }, 2).overnights).toEqual([null, null]);
    expect(normalizeTimetableSettings({ overnights: [null, '06:00'] }, -1).overnights).toEqual([]);
  });

  it('setOvernightAt: 중간 자리만 바꾸고, 형식이 틀린 값은 무시한다', () => {
    expect(setOvernightAt([], 4, 1, '07:00')).toEqual([null, '07:00', null, null]);
    expect(setOvernightAt([null, '07:00', null, null], 4, 1, null)).toEqual([null, null, null, null]);
    expect(setOvernightAt([null, '07:00', null], 3, 1, '05:30')).toEqual([null, '05:30', null]);
    expect(setOvernightAt([null, null, null], 3, 0, '07:00')).toEqual([null, null, null]);
    expect(setOvernightAt([null, null, null], 3, 2, '07:00')).toEqual([null, null, null]);
    expect(setOvernightAt([null, null, null], 3, 1, '7:00')).toEqual([null, null, null]);
  });

  it('setOvernightAt은 입력 배열을 바꾸지 않는다', () => {
    const overnights = [null, null, null];

    setOvernightAt(overnights, 3, 1, '07:00');

    expect(overnights).toEqual([null, null, null]);
  });
});

describe('computeOvernightDepartureMs — 도착한 로컬 날짜 + 1일 (F30-B)', () => {
  it('월말·연말을 넘긴다', () => {
    expect(
      computeOvernightDepartureMs(new Date(2026, 4, 31, 18, 0).getTime(), { hours: 7, minutes: 0 }),
    ).toBe(new Date(2026, 5, 1, 7, 0).getTime());
    expect(
      computeOvernightDepartureMs(new Date(2026, 11, 31, 23, 59).getTime(), { hours: 6, minutes: 30 }),
    ).toBe(new Date(2027, 0, 1, 6, 30).getTime());
  });

  it('자정을 넘긴 도착이면 그 도착일의 다음 날', () => {
    expect(computeOvernightDepartureMs(new Date(2026, 4, 2, 0, 30).getTime(), { hours: 7, minutes: 0 })).toBe(
      new Date(2026, 4, 3, 7, 0).getTime(),
    );
  });
});

describe('buildTimetable — 숙박 지점 (F30-B)', () => {
  it('숙박 1곳: 다음 날 HH:mm 출발, 숙박 지점의 머묾은 쓰지 않는다, 일차별 요약', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: 3 * HOUR, distance: 4000 },
        { durationSeconds: 2 * HOUR, distance: 3000 },
        { durationSeconds: 4 * HOUR, distance: 5000 },
      ],
      departure: localIso(5, 1, 6, 0),
      settings: settingsOf({ stayMinutes: [0, 30, 45, 0], overnights: [null, null, '07:00', null] }, 4),
    });

    expect(
      timetable.rows.map((row) => [row.arrival, row.departure, row.stayMinutes, row.day, row.isOvernight]),
    ).toEqual([
      [null, localIso(5, 1, 6, 0), 0, 1, false],
      [localIso(5, 1, 9, 0), localIso(5, 1, 9, 30), 30, 1, false],
      [localIso(5, 1, 11, 30), localIso(5, 2, 7, 0), 0, 1, true],
      [localIso(5, 2, 11, 0), null, 0, 2, false],
    ]);
    expect(timetable.days).toEqual([
      {
        day: 1,
        startIndex: 0,
        endIndex: 2,
        departure: localIso(5, 1, 6, 0),
        arrival: localIso(5, 1, 11, 30),
        distance: 7000,
        movingSeconds: 18000,
        restSeconds: 0,
        staySeconds: 1800,
        totalSeconds: 19800,
      },
      {
        day: 2,
        startIndex: 2,
        endIndex: 3,
        departure: localIso(5, 2, 7, 0),
        arrival: localIso(5, 2, 11, 0),
        distance: 5000,
        movingSeconds: 14400,
        restSeconds: 0,
        staySeconds: 0,
        totalSeconds: 14400,
      },
    ]);
    // 숙박 대기 제외 합 34200초, 벽시계 경과 5/1 06:00 → 5/2 11:00 = 29시간
    expect(timetable.totals).toEqual({
      movingSeconds: 32400,
      restSeconds: 0,
      staySeconds: 1800,
      activeSeconds: 34200,
      elapsedSeconds: 104400,
    });
    expect(timetable.rows[2]?.departureElapsedSeconds).toBe(90000);
  });

  it('숙박 2곳 + 자정을 넘긴 도착: 항상 도착 로컬 날짜 + 1일', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: 5 * HOUR, distance: 6000 },
        { durationSeconds: 3 * HOUR, distance: 4000 },
        { durationSeconds: 2 * HOUR, distance: 2000 },
      ],
      departure: localIso(5, 1, 20, 0),
      settings: settingsOf({ overnights: [null, '06:30', '08:00', null] }, 4),
    });

    expect(timetable.rows.map((row) => [row.arrival, row.departure, row.day])).toEqual([
      [null, localIso(5, 1, 20, 0), 1],
      // 5/2 01:00 도착(이미 다음 날) → 5/3 06:30 출발
      [localIso(5, 2, 1, 0), localIso(5, 3, 6, 30), 1],
      [localIso(5, 3, 9, 30), localIso(5, 4, 8, 0), 2],
      [localIso(5, 4, 10, 0), null, 3],
    ]);
    expect(
      timetable.days.map((day) => [day.day, day.startIndex, day.endIndex, day.distance, day.totalSeconds]),
    ).toEqual([
      [1, 0, 1, 6000, 18000],
      [2, 1, 2, 4000, 10800],
      [3, 2, 3, 2000, 7200],
    ]);
    expect(timetable.totals.activeSeconds).toBe(36000);
    // 5/1 20:00 → 5/4 10:00 = 62시간
    expect(timetable.totals.elapsedSeconds).toBe(223200);
  });

  it('휴식은 그 날 걷는 시간에 비례해 일차 합계에 들어간다', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: 2 * HOUR, distance: 3000 },
        { durationSeconds: HOUR, distance: 1000 },
      ],
      departure: localIso(5, 1, 6, 0),
      settings: settingsOf({ restMinutesPerHour: 10, overnights: [null, '07:00', null] }, 3),
    });

    expect(timetable.days.map((day) => [day.movingSeconds, day.restSeconds, day.totalSeconds])).toEqual([
      [7200, 1200, 8400],
      [3600, 600, 4200],
    ]);
    expect(timetable.totals).toMatchObject({ movingSeconds: 10800, restSeconds: 1800, activeSeconds: 12600 });
  });

  it('출발점·도착점의 숙박 값은 쓰지 않는다', () => {
    const timetable = buildTimetable({
      legs: [{ durationSeconds: HOUR, distance: 1000 }],
      departure: localIso(5, 1, 6, 0),
      settings: settingsOf({ overnights: ['07:00', '07:00'] }, 2),
    });

    expect(timetable.days).toHaveLength(1);
    expect(timetable.rows.every((row) => !row.isOvernight)).toBe(true);
  });

  it('숙박이 없으면 기존과 같고 days는 1개, activeSeconds = elapsedSeconds', () => {
    const legs = [
      { durationSeconds: 3600, distance: 3000 },
      { durationSeconds: 1800, distance: 1500 },
    ];
    const departure = '2026-05-01T00:00:00.000Z';
    const base: TimetableSettings = {
      pace: HikingPace.SLOW,
      pack: PackWeight.HEAVY,
      restMinutesPerHour: 10,
      stayMinutes: [0, 15, 0],
    };
    const withoutField = buildTimetable({ legs, departure, settings: base });
    const allNull = buildTimetable({
      legs,
      departure,
      settings: { ...base, overnights: [null, null, null] },
    });

    expect(allNull).toEqual(withoutField);
    expect(withoutField.days).toEqual([
      {
        day: 1,
        startIndex: 0,
        endIndex: 2,
        departure: '2026-05-01T00:00:00.000Z',
        arrival: '2026-05-01T03:06:00.000Z',
        distance: 4500,
        movingSeconds: 8775,
        restSeconds: 1462.5,
        staySeconds: 900,
        totalSeconds: 11137.5,
      },
    ]);
    expect(withoutField.totals.activeSeconds).toBe(11137.5);
    expect(withoutField.totals.elapsedSeconds).toBe(11137.5);
  });

  it('가상 등산 경과: 숙박 지점 다음 구간은 다음 날 아침 출발부터 이어진다', () => {
    const timetable = buildTimetable({
      legs: [
        { durationSeconds: HOUR, distance: 1000 },
        { durationSeconds: HOUR, distance: 1000 },
      ],
      departure: localIso(5, 1, 18, 0),
      settings: settingsOf({ overnights: [null, '07:00', null] }, 3),
    });

    // 19:00 도착 → 다음 날 07:00 출발 = 13시간 경과
    expect(interpolateTimetableElapsed(timetable, 0, 1)).toBe(3600);
    expect(interpolateTimetableElapsed(timetable, 1, 0)).toBe(46800);
    expect(interpolateTimetableElapsed(timetable, 1, 0.5)).toBe(48600);
  });

  it('다음 날 출발이 Date 범위를 넘으면 예외 없이 빈 결과', () => {
    const run = () =>
      buildTimetable({
        legs: [
          { durationSeconds: 600, distance: 500 },
          { durationSeconds: 600, distance: 500 },
        ],
        departure: '+275760-09-12T20:00:00.000Z',
        settings: settingsOf({ overnights: [null, '07:00', null] }, 3),
      });

    expect(run).not.toThrow();
    expect(run()).toEqual(EMPTY_TIMETABLE);
  });
});
