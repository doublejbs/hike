import { describe, expect, it } from 'vitest';
import type { DaylightPlan } from '@shared/model/DaylightPlan';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { planDaylight, planDaylightSafely } from '@shared/domain/sun/DaylightPlanner';
import { SUNSET_BUFFER_MINUTES, computeLatestDeparture } from '@shared/domain/route/TimetableDaylight';
import { LATEST_DEPARTURE_IMPOSSIBLE_TEXT, describeLatestDeparture } from '@renderer/util/RouteSchedule';
import { formatClock } from '@renderer/util/Format';

const SUMMIT: GeoPoint = { lng: 126.98, lat: 37.66 };
const HOUR_SECONDS = 3600;

/** 2026-06-21 06:00 KST */
const SUMMER_MORNING = new Date('2026-06-20T21:00:00.000Z');
/** 2026-12-21 06:00 KST */
const WINTER_MORNING = new Date('2026-12-20T21:00:00.000Z');
/** 2026-06-21 21:30 KST — 그날 시민 박명 종료(20:28 KST) 이후라 다음 날 일몰로 역산한다 */
const SUMMER_NIGHT = new Date('2026-06-21T12:30:00.000Z');

const daylightAt = (departure: Date, durationSeconds: number): DaylightPlan | null =>
  planDaylightSafely({ summit: SUMMIT, departure, durationSeconds });

const latestAt = (departure: Date, totalSeconds: number) =>
  computeLatestDeparture({ daylight: daylightAt(departure, totalSeconds), totalSeconds });

/** 일출·일몰만 쓰는 일조 결과 (나머지는 역산에 쓰지 않는다) */
const daylightOf = (sunrise: string, sunset: string): DaylightPlan => ({
  sunrise,
  sunset,
  dusk: sunset,
  departure: sunrise,
  arrival: sunrise,
  marginMinutes: 0,
  departsBeforeSunrise: false,
  arrivesAfterSunset: false,
  darkMinutes: 0,
  isNightHike: false,
});

describe('computeLatestDeparture — 일몰 역산 (F27-C)', () => {
  it('늦어도 출발 = 일몰 − 여유 30분 − 전체 소요 (분 단위 내림)', () => {
    // 북한산 2026-06-21 일몰 10:56:59.191Z − 30분 − 8:00:17.5 = 02:26:41.691Z → 02:26 (11:26 KST)
    const result = latestAt(SUMMER_MORNING, 8 * HOUR_SECONDS + 17.5);

    expect(SUNSET_BUFFER_MINUTES).toBe(30);
    expect(result).toEqual({
      canFinishInDaylight: true,
      latestDeparture: '2026-06-21T02:26:00.000Z',
      sunrise: '2026-06-20T20:10:42.219Z',
      sunset: '2026-06-21T10:56:59.191Z',
    });
  });

  it('넘겨받은 일조 결과의 일출·일몰로 역산한다 (일조를 다시 계산하지 않는다)', () => {
    const result = computeLatestDeparture({
      daylight: daylightOf('2026-06-21T05:00:00.000Z', '2026-06-21T19:00:00.000Z'),
      totalSeconds: 8 * HOUR_SECONDS + 17.5,
    });

    // 19:00 − 0:30 − 8:00:17.5 = 10:29:42.5 → 10:29
    expect(result).toEqual({
      canFinishInDaylight: true,
      latestDeparture: '2026-06-21T10:29:00.000Z',
      sunrise: '2026-06-21T05:00:00.000Z',
      sunset: '2026-06-21T19:00:00.000Z',
    });
  });

  it('출발 시각과 관계없이 같은 날의 일몰로 역산한다', () => {
    const early = latestAt(SUMMER_MORNING, 4 * HOUR_SECONDS);
    const later = latestAt(new Date(SUMMER_MORNING.getTime() + 3 * HOUR_SECONDS * 1000), 4 * HOUR_SECONDS);

    expect(later?.latestDeparture).toBe(early?.latestDeparture);
  });

  it('박명 이후 출발이면 다음 날 일몰로 역산한다', () => {
    // 다음 날 일몰 2026-06-22T10:57:11.240Z − 30분 − 3시간 = 07:27:11.24Z → 07:27 (16:27 KST)
    expect(latestAt(SUMMER_NIGHT, 3 * HOUR_SECONDS)?.latestDeparture).toBe('2026-06-22T07:27:00.000Z');
  });

  it('역산 시각이 그날 일출보다 이르면 하루 안에 마칠 수 없다', () => {
    expect(latestAt(WINTER_MORNING, 12 * HOUR_SECONDS)).toMatchObject({
      canFinishInDaylight: false,
      latestDeparture: null,
    });
  });

  it('역산 시각이 일출과 같거나 늦으면 가능하다', () => {
    const daylight = planDaylight({ summit: SUMMIT, departure: WINTER_MORNING, durationSeconds: 0 });
    const dayLengthSeconds = (Date.parse(daylight.sunset) - Date.parse(daylight.sunrise)) / 1000;

    expect(
      computeLatestDeparture({ daylight, totalSeconds: dayLengthSeconds - SUNSET_BUFFER_MINUTES * 60 - 120 })
        ?.canFinishInDaylight,
    ).toBe(true);
    expect(
      computeLatestDeparture({ daylight, totalSeconds: dayLengthSeconds - SUNSET_BUFFER_MINUTES * 60 + 120 })
        ?.canFinishInDaylight,
    ).toBe(false);
  });

  it('분 내림한 시각이 일출보다 앞서면 가능으로 안내하지 않는다', () => {
    const daylight = daylightOf('2026-06-21T05:10:30.000Z', '2026-06-21T19:00:00.000Z');
    // 내리기 전 05:10:40 (일출 10초 뒤) → 내리면 05:10:00 (일출 30초 전)
    const beforeFloor = (19 * 60 - 30 - (5 * 60 + 10)) * 60 - 40;
    const exact = (19 * 60 - 30 - (5 * 60 + 11)) * 60;

    expect(computeLatestDeparture({ daylight, totalSeconds: beforeFloor })).toMatchObject({
      canFinishInDaylight: false,
      latestDeparture: null,
    });
    // 내린 값이 일출 이후(05:11:00)면 가능
    expect(computeLatestDeparture({ daylight, totalSeconds: exact })).toMatchObject({
      canFinishInDaylight: true,
      latestDeparture: '2026-06-21T05:11:00.000Z',
    });
  });

  it('역산 시각이 Date 범위를 벗어나면 예외 없이 null', () => {
    const daylight = daylightOf('-271821-04-20T00:00:00.000Z', '-271821-04-20T01:00:00.000Z');

    expect(() => computeLatestDeparture({ daylight, totalSeconds: 2 * HOUR_SECONDS })).not.toThrow();
    expect(computeLatestDeparture({ daylight, totalSeconds: 2 * HOUR_SECONDS })).toBeNull();
    expect(
      computeLatestDeparture({
        daylight: daylightOf('+275760-09-12T12:00:00.000Z', '+275760-09-13T00:00:00.000Z'),
        totalSeconds: HOUR_SECONDS,
      })?.latestDeparture,
    ).toBe('+275760-09-12T22:30:00.000Z');
  });

  it('일조 결과가 없거나 소요 시간이 0 이하·유한하지 않으면 null', () => {
    expect(computeLatestDeparture({ daylight: null, totalSeconds: HOUR_SECONDS })).toBeNull();
    expect(latestAt(new Date('x'), HOUR_SECONDS)).toBeNull();

    for (const totalSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        computeLatestDeparture({ daylight: daylightAt(SUMMER_MORNING, HOUR_SECONDS), totalSeconds }),
      ).toBeNull();
    }
  });
});

describe('describeLatestDeparture — 문구', () => {
  it('가능하면 "늦어도 HH:mm 출발", 불가능하면 안내 문구, 계산 불가면 null', () => {
    const result = latestAt(SUMMER_MORNING, 5 * HOUR_SECONDS);

    expect(describeLatestDeparture(result, SUMMER_MORNING)).toBe(
      `늦어도 ${formatClock(new Date(result!.latestDeparture!))} 출발`,
    );
    expect(describeLatestDeparture(latestAt(WINTER_MORNING, 14 * HOUR_SECONDS), WINTER_MORNING)).toBe(
      LATEST_DEPARTURE_IMPOSSIBLE_TEXT,
    );
    expect(LATEST_DEPARTURE_IMPOSSIBLE_TEXT).toBe('하루 안에 마치기 어렵습니다');
    expect(describeLatestDeparture(null, SUMMER_MORNING)).toBeNull();
  });

  it('박명 이후 출발로 다음 날 일몰 기준이 되면 "+1일"을 붙인다', () => {
    // 출발 06-21 21:30 KST, 늦어도 06-22 16:27 KST (UTC−8 ~ UTC+12 어디서나 로컬 날짜가 하루 다르다)
    const text = describeLatestDeparture(latestAt(SUMMER_NIGHT, 3 * HOUR_SECONDS), SUMMER_NIGHT);

    expect(text).toMatch(/^늦어도 \d{2}:\d{2} \+1일 출발$/);
  });
});
