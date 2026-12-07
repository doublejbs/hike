import { getTimes } from 'suncalc';
import { describe, expect, it } from 'vitest';
import { evaluateSunsetRisk, SUNSET_WARNING_MARGIN_MS } from '@shared/domain/field/SunsetRisk';
import { SunsetRiskLevel } from '@shared/model/SunsetRiskLevel';

// 북한산 백운대, 2026-06-21 (하지). 서울 일몰 약 19:57 KST(10:57Z)
const SUMMIT = { lng: 126.9779, lat: 37.6584 };
// 트롬쇠(노르웨이) — 동지 무렵 극야, 하지 무렵 백야
const TROMSO = { lng: 18.96, lat: 69.65 };
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** 같은 날 정오(KST)의 suncalc 일몰 — 기대값 기준 */
const SUNSET_MS = getTimes(new Date('2026-06-21T03:30:00Z'), SUMMIT.lat, SUMMIT.lng).sunset?.getTime() ?? Number.NaN;

describe('SunsetRisk', () => {
  it('경고 여유는 30분이다', () => {
    expect(SUNSET_WARNING_MARGIN_MS).toBe(30 * MINUTE_MS);
  });

  it('그날 일몰 시각을 돌려준다', () => {
    const { sunsetMs } = evaluateSunsetRisk({
      point: SUMMIT,
      nowMs: Date.parse('2026-06-21T01:00:00Z'),
      arrivalMs: Date.parse('2026-06-21T05:00:00Z'),
    });

    expect(sunsetMs).not.toBeNull();
    expect(Math.abs((sunsetMs ?? 0) - Date.parse('2026-06-21T10:57:00Z'))).toBeLessThan(10 * MINUTE_MS);
    expect(Math.abs((sunsetMs ?? 0) - SUNSET_MS)).toBeLessThan(MINUTE_MS);
  });

  it('일몰 30분 전보다 먼저 도착하면 안전하다', () => {
    const result = evaluateSunsetRisk({
      point: SUMMIT,
      nowMs: SUNSET_MS - 5 * HOUR_MS,
      arrivalMs: SUNSET_MS - 31 * MINUTE_MS,
    });

    expect(result.level).toBe(SunsetRiskLevel.SAFE);
  });

  it('일몰 30분 전 ~ 일몰 사이 도착이면 경고다', () => {
    const nowMs = SUNSET_MS - 3 * HOUR_MS;

    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs, arrivalMs: SUNSET_MS - 30 * MINUTE_MS }).level).toBe(
      SunsetRiskLevel.WARNING,
    );
    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs, arrivalMs: SUNSET_MS - 10 * MINUTE_MS }).level).toBe(
      SunsetRiskLevel.WARNING,
    );
    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs, arrivalMs: SUNSET_MS }).level).toBe(SunsetRiskLevel.WARNING);
  });

  it('일몰 이후 도착이면 위험이다', () => {
    const result = evaluateSunsetRisk({
      point: SUMMIT,
      nowMs: SUNSET_MS - HOUR_MS,
      arrivalMs: SUNSET_MS + 1,
    });

    expect(result.level).toBe(SunsetRiskLevel.DANGER);
  });

  it('이미 일몰이 지났으면 도착 시각과 관계없이 일몰 후다', () => {
    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs: SUNSET_MS, arrivalMs: SUNSET_MS + HOUR_MS }).level).toBe(
      SunsetRiskLevel.AFTER_SUNSET,
    );
    // 밤 23:30 KST — 다음 날 일몰이 아니라 그날 일몰과 비교한다
    const late = evaluateSunsetRisk({
      point: SUMMIT,
      nowMs: Date.parse('2026-06-21T14:30:00Z'),
      arrivalMs: Date.parse('2026-06-21T15:00:00Z'),
    });

    expect(late.level).toBe(SunsetRiskLevel.AFTER_SUNSET);
    expect(Math.abs((late.sunsetMs ?? 0) - SUNSET_MS)).toBeLessThan(MINUTE_MS);
  });

  it('일몰이 없는 날(극야·백야)은 안전, 일몰 시각 null이다', () => {
    expect(
      evaluateSunsetRisk({
        point: TROMSO,
        nowMs: Date.parse('2026-12-21T10:00:00Z'),
        arrivalMs: Date.parse('2026-12-21T20:00:00Z'),
      }),
    ).toEqual({ level: SunsetRiskLevel.SAFE, sunsetMs: null });
    expect(
      evaluateSunsetRisk({
        point: TROMSO,
        nowMs: Date.parse('2026-06-21T10:00:00Z'),
        arrivalMs: Date.parse('2026-06-21T20:00:00Z'),
      }),
    ).toEqual({ level: SunsetRiskLevel.SAFE, sunsetMs: null });
  });

  it('현재 시각·좌표가 올바르지 않으면 판정하지 않는다', () => {
    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs: Number.NaN, arrivalMs: SUNSET_MS })).toEqual({
      level: SunsetRiskLevel.SAFE,
      sunsetMs: null,
    });
    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs: 9e15, arrivalMs: SUNSET_MS })).toEqual({
      level: SunsetRiskLevel.SAFE,
      sunsetMs: null,
    });
    expect(
      evaluateSunsetRisk({ point: { lng: Number.NaN, lat: 37 }, nowMs: SUNSET_MS - HOUR_MS, arrivalMs: SUNSET_MS }),
    ).toEqual({ level: SunsetRiskLevel.SAFE, sunsetMs: null });
  });

  it('도착 시각이 숫자가 아니면 일몰 전에는 안전, 끝없이 늦으면 위험으로 본다', () => {
    const nowMs = SUNSET_MS - HOUR_MS;

    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs, arrivalMs: Number.NaN }).level).toBe(SunsetRiskLevel.SAFE);
    expect(evaluateSunsetRisk({ point: SUMMIT, nowMs, arrivalMs: Number.POSITIVE_INFINITY }).level).toBe(
      SunsetRiskLevel.DANGER,
    );
  });
});
