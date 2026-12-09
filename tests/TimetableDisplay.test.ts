import { describe, expect, it } from 'vitest';
import type { LatestDeparture } from '@shared/domain/route/TimetableDaylight';
import { SUNSET_BUFFER_MINUTES } from '@shared/domain/route/TimetableDaylight';
import { LatestDepartureDisplayMode } from '@renderer/model/LatestDepartureDisplayMode';
import { describeTightMarginNotice } from '@renderer/ui/inspector/useDaylightCardState';
import { createDefaultTimetableSettings } from '@shared/domain/route/TimetableSettingsRules';
import { commitFocusedInput } from '@renderer/util/FocusCommit';
import { countLocalDayOffset, formatClockWithDayOffset, formatDayOffset } from '@renderer/util/Format';
import type { TimetableDraftBase } from '@renderer/util/TimetableDisplay';
import {
  LATEST_DEPARTURE_BASIS_TEXT,
  LATEST_DEPARTURE_IMPOSSIBLE_DETAIL,
  formatPauseBreakdown,
  isSameDraftBase,
  labelTimetableRow,
  parseMinutesDraft,
  resolveLatestDepartureMode,
  resolveTimetableDraft,
} from '@renderer/util/TimetableDisplay';

/** 로컬 시각으로 만든 날짜 (시간대와 관계없이 같은 결과) */
const local = (day: number, hours: number, minutes: number): Date => new Date(2026, 5, day, hours, minutes);

describe('날짜를 넘기는 시각 표시 (F27-D)', () => {
  const base = local(21, 6, 0);

  it('출발일과 같은 날이면 HH:mm만', () => {
    expect(countLocalDayOffset(local(21, 23, 59), base)).toBe(0);
    expect(formatClockWithDayOffset(local(21, 23, 59), base)).toBe('23:59');
    expect(formatClockWithDayOffset(local(21, 0, 0), base)).toBe('00:00');
  });

  it('자정을 넘기면 +1일, N일 뒤면 +N일', () => {
    expect(countLocalDayOffset(local(22, 0, 10), base)).toBe(1);
    expect(formatClockWithDayOffset(local(22, 0, 10), base)).toBe('00:10 +1일');
    expect(formatClockWithDayOffset(local(23, 5, 30), base)).toBe('05:30 +2일');
  });

  it('날짜 표기만 따로 (KPI 단위 자리)', () => {
    expect(formatDayOffset(local(21, 12, 0), base)).toBeNull();
    expect(formatDayOffset(local(22, 1, 0), base)).toBe('+1일');
    expect(formatDayOffset(local(20, 1, 0), base)).toBe('−1일');
  });

  it('전날이면 −1일', () => {
    expect(countLocalDayOffset(local(20, 23, 50), base)).toBe(-1);
    expect(formatClockWithDayOffset(local(20, 23, 50), base)).toBe('23:50 −1일');
  });

  it('출발 시각이 자정 가까이여도 로컬 날짜로만 비교한다', () => {
    const lateBase = local(21, 23, 50);

    expect(formatClockWithDayOffset(local(22, 0, 5), lateBase)).toBe('00:05 +1일');
    expect(formatClockWithDayOffset(local(21, 23, 55), lateBase)).toBe('23:55');
  });

  it('유효하지 않은 날짜면 날짜 표기를 붙이지 않는다', () => {
    expect(countLocalDayOffset(new Date('x'), base)).toBe(0);
    expect(countLocalDayOffset(base, new Date('x'))).toBe(0);
  });
});

describe('parseMinutesDraft — 숫자 입력 draft 정규화 (F27-D)', () => {
  it('정수는 그대로, 소수는 반올림, 범위 밖은 잘라 쓴다', () => {
    expect(parseMinutesDraft('15', 10, 0, 30)).toBe(15);
    expect(parseMinutesDraft(' 7 ', 10, 0, 30)).toBe(7);
    expect(parseMinutesDraft('05', 10, 0, 30)).toBe(5);
    expect(parseMinutesDraft('12.6', 10, 0, 30)).toBe(13);
    expect(parseMinutesDraft('31', 10, 0, 30)).toBe(30);
    expect(parseMinutesDraft('9999', 0, 0, 600)).toBe(600);
    expect(parseMinutesDraft('-5', 10, 0, 30)).toBe(0);
  });

  it('빈 값은 최솟값, 숫자가 아니면("-" 등) 이전 값', () => {
    expect(parseMinutesDraft('', 10, 0, 30)).toBe(0);
    expect(parseMinutesDraft('   ', 10, 0, 30)).toBe(0);
    expect(parseMinutesDraft('-', 10, 0, 30)).toBe(10);
    expect(parseMinutesDraft('abc', 20, 0, 600)).toBe(20);
    expect(parseMinutesDraft('Infinity', 20, 0, 600)).toBe(20);
  });

  it('텍스트 입력 원문: "1e"·"--"·"1.2.3"은 이전 값, "1e1"·"2.5"는 숫자로 본다', () => {
    expect(parseMinutesDraft('1e', 12, 0, 30)).toBe(12);
    expect(parseMinutesDraft('--', 12, 0, 30)).toBe(12);
    expect(parseMinutesDraft('1.2.3', 12, 0, 30)).toBe(12);
    expect(parseMinutesDraft('분', 12, 0, 30)).toBe(12);
    expect(parseMinutesDraft('1e1', 12, 0, 30)).toBe(10);
    expect(parseMinutesDraft('2.5', 12, 0, 30)).toBe(3);
    expect(parseMinutesDraft('1e9', 12, 0, 600)).toBe(600);
  });
});

describe('resolveTimetableDraft — 기준이 바뀌면 입력 중 값 폐기 (F27-D)', () => {
  const createBase = (waypointCount: number): TimetableDraftBase => ({
    settings: createDefaultTimetableSettings(waypointCount),
    waypoints: Array.from({ length: waypointCount }, (_, index) => ({ index })),
    isAvailable: true,
  });

  it('draft가 없으면 현재 기준의 빈 draft', () => {
    const base = createBase(3);
    const draft = resolveTimetableDraft(null, base);

    expect(draft.base).toBe(base);
    expect(draft.rest).toBeNull();
    expect(draft.stays).toEqual({});
  });

  it('같은 기준(같은 참조)이면 draft를 그대로 쓴다', () => {
    const base = createBase(3);
    const draft = { base, rest: '12', stays: { 1: '30' } };

    expect(resolveTimetableDraft(draft, { ...base })).toBe(draft);
    expect(isSameDraftBase(base, { ...base })).toBe(true);
  });

  it('설정이 바뀌면(계획 불러오기·경유점 추가/삭제/뒤집기) 폐기한다', () => {
    const base = createBase(3);
    const draft = { base, rest: '12', stays: { 1: '30' } };
    const next = { ...base, settings: { ...base.settings, stayMinutes: [0, 0, 0, 0] } };
    const resolved = resolveTimetableDraft(draft, next);

    expect(isSameDraftBase(base, next)).toBe(false);
    expect(resolved.base).toBe(next);
    expect(resolved.rest).toBeNull();
    expect(resolved.stays).toEqual({});
  });

  it('경유점 배열이 바뀌어도 폐기한다 (분석 LOADING으로 행이 사라진 경우 포함)', () => {
    const base = createBase(3);
    const draft = { base, rest: null, stays: { 1: '30' } };

    expect(resolveTimetableDraft(draft, { ...base, waypoints: [...base.waypoints] }).stays).toEqual({});
  });

  it('잠금 전환이면 폐기한다', () => {
    const base = createBase(3);
    const draft = { base, rest: '5', stays: {} };

    expect(resolveTimetableDraft(draft, { ...base, isAvailable: false }).rest).toBeNull();
  });
});

describe('commitFocusedInput — 저장 전에 입력 중 값을 반영 (F27-D)', () => {
  const createFakeDocument = (tagName: string, onBlur: () => void) =>
    ({ activeElement: { tagName, blur: onBlur } }) as unknown as Pick<Document, 'activeElement'>;

  it('포커스된 입력을 blur해 커밋이 동기적으로 먼저 끝난다', () => {
    const calls: string[] = [];
    const fakeDocument = createFakeDocument('INPUT', () => calls.push('blur'));

    commitFocusedInput(fakeDocument);
    calls.push('save');

    expect(calls).toEqual(['blur', 'save']);
  });

  it('입력이 아니거나 포커스가 없으면 아무것도 하지 않는다', () => {
    const calls: string[] = [];

    commitFocusedInput(createFakeDocument('BUTTON', () => calls.push('blur')));
    commitFocusedInput({ activeElement: null });

    expect(calls).toEqual([]);
  });
});

describe('시간표 라벨·요약 문구 (F27-D)', () => {
  it('처음은 "출발", 끝은 "도착", 사이는 "경유" (번호는 배지에만)', () => {
    expect([0, 1, 2, 3].map((index) => labelTimetableRow(index, 3))).toEqual(['출발', '경유', '경유', '도착']);
  });

  it('요약 내역 한 줄', () => {
    expect(
      formatPauseBreakdown({
        movingSeconds: 9360,
        restSeconds: 1560,
        staySeconds: 0,
        activeSeconds: 10920,
        elapsedSeconds: 10920,
      }),
    ).toBe('휴식 26m · 머묾 0m');
    expect(
      formatPauseBreakdown({
        movingSeconds: 0,
        restSeconds: 4800,
        staySeconds: 1800,
        activeSeconds: 6600,
        elapsedSeconds: 6600,
      }),
    ).toBe('휴식 1h 20m · 머묾 30m');
  });

  it('일몰 여유 문구는 SUNSET_BUFFER_MINUTES에서 만든다', () => {
    expect(LATEST_DEPARTURE_BASIS_TEXT).toBe(`일몰 ${SUNSET_BUFFER_MINUTES}분 전 도착 기준`);
    expect(LATEST_DEPARTURE_IMPOSSIBLE_DETAIL).toContain(`일몰 ${SUNSET_BUFFER_MINUTES}분 전까지`);
  });
});

describe('resolveLatestDepartureMode — 늦어도 출발 표시 모드 (F27-D)', () => {
  const latestOf = (canFinishInDaylight: boolean): LatestDeparture => ({
    canFinishInDaylight,
    latestDeparture: canFinishInDaylight ? '2026-06-21T02:26:00.000Z' : null,
    sunrise: '2026-06-20T20:10:42.219Z',
    sunset: '2026-06-21T10:56:59.191Z',
  });

  it('계산 불가면 숨김, 가능하면 시각, 불가능하면 경고', () => {
    expect(resolveLatestDepartureMode(null)).toBe(LatestDepartureDisplayMode.HIDDEN);
    expect(resolveLatestDepartureMode(latestOf(true))).toBe(LatestDepartureDisplayMode.AVAILABLE);
    expect(resolveLatestDepartureMode(latestOf(false))).toBe(LatestDepartureDisplayMode.IMPOSSIBLE);
  });
});

describe('일조 카드 여유 부족 문구 (F27-C)', () => {
  it('시간표(휴식·머묾 포함) 기준이면 "휴식 시간을 고려하면" 문구를 쓰지 않는다', () => {
    expect(describeTightMarginNotice(false)).toContain('휴식 시간을 고려하면');
    expect(describeTightMarginNotice(true)).not.toContain('휴식 시간을 고려하면');
    expect(describeTightMarginNotice(true)).toContain('휴식·머묾 포함');
  });
});
