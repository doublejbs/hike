import { describe, expect, it } from 'vitest';
import { planDaylight, planDaylightSafely } from '@shared/domain/sun/DaylightPlanner';

// 북한산 백운대, 2026-06-21 (하지). 서울 일출 약 05:11 KST(20:11Z 전날), 일몰 약 19:57 KST(10:57Z)
const SUMMIT = { lng: 126.9779, lat: 37.6584 };
const HOUR = 3600;
// 트롬쇠(노르웨이) — 동지 무렵 극야, 하지 무렵 백야
const TROMSO = { lng: 18.96, lat: 69.65 };

describe('DaylightPlanner', () => {
  it('하지의 일출·일몰 시각을 계산한다', () => {
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T00:00:00Z'), durationSeconds: 4 * HOUR });
    const sunrise = new Date(plan.sunrise).getTime();
    const sunset = new Date(plan.sunset).getTime();

    expect(Math.abs(sunrise - Date.parse('2026-06-20T20:11:00Z'))).toBeLessThan(10 * 60_000);
    expect(Math.abs(sunset - Date.parse('2026-06-21T10:57:00Z'))).toBeLessThan(10 * 60_000);
    expect(new Date(plan.dusk).getTime()).toBeGreaterThan(sunset);
  });

  it('낮 시간 안의 산행은 경고가 없고 여유 시간이 양수다', () => {
    // 09:00 KST 출발, 4시간
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T00:00:00Z'), durationSeconds: 4 * HOUR });

    expect(plan.departure).toBe('2026-06-21T00:00:00.000Z');
    expect(plan.arrival).toBe('2026-06-21T04:00:00.000Z');
    expect(plan.arrivesAfterSunset).toBe(false);
    expect(plan.departsBeforeSunrise).toBe(false);
    expect(plan.marginMinutes).toBeGreaterThan(400);
    expect(plan.marginMinutes).toBeLessThan(430);
  });

  it('일몰 이후 도착하면 경고하고 여유 시간이 음수다', () => {
    // 15:00 KST 출발, 7시간 → 22:00 KST 도착
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T06:00:00Z'), durationSeconds: 7 * HOUR });

    expect(plan.arrivesAfterSunset).toBe(true);
    expect(plan.marginMinutes).toBeLessThan(0);
  });

  it('일출 전 출발을 감지한다', () => {
    // 04:00 KST 출발
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-20T19:00:00Z'), durationSeconds: 2 * HOUR });

    expect(plan.departsBeforeSunrise).toBe(true);
    expect(plan.arrivesAfterSunset).toBe(false);
  });

  it('자정 직후(지방 태양시로는 전날) 출발도 당일 일몰과 비교한다', () => {
    // 00:15 KST(6/21) 출발 — 127°E의 지방 태양시는 약 23:43(6/20)이다
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-20T15:15:00Z'), durationSeconds: 2 * HOUR });
    const sunset = new Date(plan.sunset).getTime();

    expect(Math.abs(sunset - Date.parse('2026-06-21T10:57:00Z'))).toBeLessThan(10 * 60_000);
    expect(plan.arrivesAfterSunset).toBe(false);
    expect(plan.departsBeforeSunrise).toBe(true);
  });

  it('평범한 낮 산행은 야간 산행이 아니다', () => {
    // 09:00 KST 출발, 4시간
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T00:00:00Z'), durationSeconds: 4 * HOUR });

    expect(plan.isNightHike).toBe(false);
  });

  it('시민 박명 종료 뒤 출발해 다음 일출 전에 끝나는 산행은 야간 산행이다 (21:40 KST)', () => {
    // 21:40 KST 출발, 2시간 → 23:40 KST 도착. 다음 날 일출과 비교된다
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T12:40:00Z'), durationSeconds: 2 * HOUR });
    const sunrise = new Date(plan.sunrise).getTime();

    expect(plan.isNightHike).toBe(true);
    expect(Math.abs(sunrise - Date.parse('2026-06-21T20:11:00Z'))).toBeLessThan(10 * 60_000);
    expect(new Date(plan.arrival).getTime()).toBeLessThan(sunrise);
  });

  it('21:20 KST 출발도 21:40과 같은 기준으로 야간 산행이다', () => {
    // 21:20 KST 출발, 2시간 — 박명 종료(약 20:27 KST) 이후라 21:40 출발과 결과가 같아야 한다
    const early = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T12:20:00Z'), durationSeconds: 2 * HOUR });
    const late = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T12:40:00Z'), durationSeconds: 2 * HOUR });

    expect(early.isNightHike).toBe(true);
    expect(early.sunrise).toBe(late.sunrise);
    expect(early.arrivesAfterSunset).toBe(late.arrivesAfterSunset);
  });

  it('밤에 출발해 일출 뒤 도착하는 무박 산행은 야간 산행이 아니고 일출 전 출발이다', () => {
    // 22:00 KST 출발, 9시간 → 07:00 KST(6/22) 도착, 일출 약 05:11 KST 이후
    const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T13:00:00Z'), durationSeconds: 9 * HOUR });

    expect(plan.departsBeforeSunrise).toBe(true);
    expect(plan.isNightHike).toBe(false);
    expect(plan.arrivesAfterSunset).toBe(false);
  });
  describe('어둠 속 이동 시간 (darkMinutes)', () => {
    it('동지 18:00 KST 출발 14시간 산행은 대부분 어둠 속이지만 일출 뒤 도착하므로 야간 산행은 아니다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-12-21T09:00:00Z'), durationSeconds: 14 * HOUR });

      expect(plan.darkMinutes).toBeGreaterThan(800);
      expect(plan.isNightHike).toBe(false);
    });

    it('하지 22:00 KST 출발 9시간 무박 산행은 다음 일출(약 05:11)까지 어둠 속이다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T13:00:00Z'), durationSeconds: 9 * HOUR });

      expect(plan.darkMinutes).toBeGreaterThanOrEqual(400);
      expect(plan.darkMinutes).toBeLessThanOrEqual(440);
      expect(plan.isNightHike).toBe(false);
    });

    it('하지 04:00 KST 출발 2시간 산행은 일출 전 약 70분이 어둠 속이다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-20T19:00:00Z'), durationSeconds: 2 * HOUR });

      expect(plan.darkMinutes).toBeGreaterThanOrEqual(60);
      expect(plan.darkMinutes).toBeLessThanOrEqual(80);
      expect(plan.isNightHike).toBe(false);
    });

    it('하지 09:00 KST 출발 4시간 산행은 어둠 속 이동이 없다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T00:00:00Z'), durationSeconds: 4 * HOUR });

      expect(plan.darkMinutes).toBe(0);
    });

    it('하지 15:00 KST 출발 7시간 산행은 일몰(약 19:57) 뒤 22:00까지 어둠 속이다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T06:00:00Z'), durationSeconds: 7 * HOUR });

      expect(plan.darkMinutes).toBeGreaterThanOrEqual(115);
      expect(plan.darkMinutes).toBeLessThanOrEqual(130);
      expect(plan.arrivesAfterSunset).toBe(true);
    });

    it('전 구간이 어둠 속인 야간 산행은 darkMinutes가 산행 시간 전체다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T12:40:00Z'), durationSeconds: 2 * HOUR });

      expect(plan.isNightHike).toBe(true);
      expect(plan.darkMinutes).toBe(120);
    });

    it('극야(트롬쇠 동지 정오)에는 전 구간이 어둠 속인 야간 산행이다', () => {
      const plan = planDaylight({ summit: TROMSO, departure: new Date('2026-12-21T12:00:00Z'), durationSeconds: 3 * HOUR });

      expect(plan.darkMinutes).toBe(180);
      expect(plan.isNightHike).toBe(true);
    });

    it('백야(트롬쇠 하지 자정 무렵)에는 어둠 속 이동이 없다', () => {
      const plan = planDaylight({ summit: TROMSO, departure: new Date('2026-06-21T22:00:00Z'), durationSeconds: 3 * HOUR });

      expect(plan.darkMinutes).toBe(0);
      expect(plan.isNightHike).toBe(false);
    });
  });

  describe('여유 시간 반올림 (marginMinutes)', () => {
    // 12/02 북한산 일몰 기준으로 도착 시각만 바꿔 여유 시간을 확인한다
    const DEC_DEPARTURE = new Date('2026-12-02T03:00:00Z');
    const SECOND_MS = 1000;
    const ONE_HOUR_MS = 3_600_000;

    it('도착이 일몰 20초 뒤면 여유 시간은 정확히 0이고 (−0 아님) 일몰 후 도착이 아니다', () => {
      const sunsetMs = Date.parse(planDaylight({ summit: SUMMIT, departure: DEC_DEPARTURE, durationSeconds: HOUR }).sunset);
      const departureMs = sunsetMs + 20 * SECOND_MS - ONE_HOUR_MS;
      const plan = planDaylight({ summit: SUMMIT, departure: new Date(departureMs), durationSeconds: HOUR });

      expect(Object.is(plan.marginMinutes, 0)).toBe(true);
      expect(plan.arrivesAfterSunset).toBe(false);
    });

    it('도착이 일몰 90초 뒤면 여유 시간이 음수이고 일몰 후 도착이다', () => {
      const sunsetMs = Date.parse(planDaylight({ summit: SUMMIT, departure: DEC_DEPARTURE, durationSeconds: HOUR }).sunset);
      const departureMs = sunsetMs + 90 * SECOND_MS - ONE_HOUR_MS;
      const plan = planDaylight({ summit: SUMMIT, departure: new Date(departureMs), durationSeconds: HOUR });

      expect(plan.marginMinutes).toBeLessThan(0);
      expect(plan.arrivesAfterSunset).toBe(true);
    });
  });

  describe('입력 검증과 계산 상한', () => {
    const JUNE_DEPARTURE = new Date('2026-06-21T00:00:00Z');
    const INVALID_INPUT_MESSAGE = '일조 계산에 사용할 출발 시각 또는 소요 시간이 올바르지 않습니다.';

    it('지속 시간이 Infinity면 무한 루프 대신 오류를 던진다', () => {
      expect(() => planDaylight({ summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: Infinity })).toThrow(INVALID_INPUT_MESSAGE);
    });

    it('지속 시간이 NaN이면 오류를 던진다', () => {
      expect(() => planDaylight({ summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: Number.NaN })).toThrow(INVALID_INPUT_MESSAGE);
    });

    it('출발 시각이 유효하지 않으면 오류를 던진다', () => {
      expect(() => planDaylight({ summit: SUMMIT, departure: new Date('invalid'), durationSeconds: 4 * HOUR })).toThrow(INVALID_INPUT_MESSAGE);
    });

    it('도착 시각이 Date 범위를 벗어나면 오류를 던진다', () => {
      expect(() => planDaylight({ summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: 1e33 })).toThrow(INVALID_INPUT_MESSAGE);
    });

    it('planDaylightSafely: 계산할 수 없는 입력이면 예외 대신 null', () => {
      expect(planDaylightSafely({ summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: 1e33 })).toBeNull();
      expect(planDaylightSafely({ summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: Infinity })).toBeNull();
      expect(planDaylightSafely({ summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: Number.NaN })).toBeNull();
      expect(planDaylightSafely({ summit: SUMMIT, departure: new Date('invalid'), durationSeconds: 4 * HOUR })).toBeNull();
    });

    it('planDaylightSafely: 정상 입력이면 planDaylight와 같은 결과', () => {
      const input = { summit: SUMMIT, departure: JUNE_DEPARTURE, durationSeconds: 4 * HOUR };

      expect(planDaylightSafely(input)).toEqual(planDaylight(input));
    });

    it('60시간 산행은 두 번의 밤과 셋째 날 저녁의 어둠을 포함하고 야간 산행은 아니다', () => {
      const plan = planDaylight({ summit: SUMMIT, departure: new Date('2026-06-21T00:00:00Z'), durationSeconds: 60 * HOUR });

      expect(plan.darkMinutes).toBeGreaterThanOrEqual(1100);
      expect(plan.darkMinutes).toBeLessThanOrEqual(1250);
      expect(plan.isNightHike).toBe(false);
    });
  });
});
