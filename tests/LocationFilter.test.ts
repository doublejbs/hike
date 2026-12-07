import { describe, expect, it } from 'vitest';
import {
  acceptLocationFix,
  ANCHOR_RESET_CONSECUTIVE_FIXES,
  ANCHOR_RESET_MAX_GAP_MS,
  areFixesConsistent,
  isUsableFix,
  MAX_FIX_ACCURACY_METERS,
  MAX_FIX_SPEED_MPS,
  shouldResetAnchor,
} from '@shared/domain/field/LocationFilter';
import type { LocationFix } from '@shared/model/LocationFix';

/** 위도 1°의 거리 (m). GeoMath의 지구 반지름 기준 */
const METERS_PER_DEGREE_LAT = (6371008.8 * Math.PI) / 180;
const BASE: LocationFix = { lng: 127, lat: 37.5, accuracy: 10, timestampMs: 1_000_000, heading: null, altitude: null };

/** BASE에서 북쪽으로 meters, 시각은 seconds 뒤인 측정값 */
const createFix = (meters: number, seconds: number, overrides: Partial<LocationFix> = {}): LocationFix => ({
  ...BASE,
  lat: BASE.lat + meters / METERS_PER_DEGREE_LAT,
  timestampMs: BASE.timestampMs + seconds * 1000,
  ...overrides,
});

describe('LocationFilter', () => {
  it('상수는 정확도 50 m, 속도 초속 10 m다', () => {
    expect(MAX_FIX_ACCURACY_METERS).toBe(50);
    expect(MAX_FIX_SPEED_MPS).toBe(10);
  });

  it('첫 점은 정확도만 보고 채택한다', () => {
    expect(acceptLocationFix(null, BASE)).toBe(true);
    expect(acceptLocationFix(null, { ...BASE, accuracy: 50 })).toBe(true);
    expect(acceptLocationFix(null, { ...BASE, accuracy: 50.1 })).toBe(false);
  });

  it('정확도가 50 m를 넘으면 버린다', () => {
    expect(acceptLocationFix(BASE, createFix(5, 5, { accuracy: 80 }))).toBe(false);
    expect(acceptLocationFix(BASE, createFix(5, 5, { accuracy: 50 }))).toBe(true);
  });

  it('정확도·좌표·시각이 숫자가 아니면 버린다', () => {
    expect(acceptLocationFix(null, { ...BASE, accuracy: Number.NaN })).toBe(false);
    expect(acceptLocationFix(null, { ...BASE, accuracy: -1 })).toBe(false);
    expect(acceptLocationFix(null, { ...BASE, lat: Number.NaN })).toBe(false);
    expect(acceptLocationFix(null, { ...BASE, timestampMs: Number.POSITIVE_INFINITY })).toBe(false);
  });

  it('직전 채택 점 대비 초속 10 m를 넘으면 버린다', () => {
    // 10초에 200 m → 초속 20 m
    expect(acceptLocationFix(BASE, createFix(200, 10))).toBe(false);
    // 10초에 90 m → 초속 9 m
    expect(acceptLocationFix(BASE, createFix(90, 10))).toBe(true);
  });

  it('시각이 같거나 뒤로 간 점은 버린다', () => {
    expect(acceptLocationFix(BASE, createFix(1, 0))).toBe(false);
    expect(acceptLocationFix(BASE, createFix(1, -5))).toBe(false);
  });
});

describe('기준점 다시 잡기 판정', () => {
  it('isUsableFix: 정확도 50 m 이하이고 좌표·시각이 숫자인 점만', () => {
    expect(isUsableFix(BASE)).toBe(true);
    expect(isUsableFix({ ...BASE, accuracy: 50.1 })).toBe(false);
    expect(isUsableFix({ ...BASE, lng: Number.NaN })).toBe(false);
  });

  it('areFixesConsistent: 이웃한 점마다 시각이 늘고 초속 10 m 이하', () => {
    expect(areFixesConsistent([])).toBe(true);
    expect(areFixesConsistent([BASE])).toBe(true);
    expect(areFixesConsistent([BASE, createFix(40, 5), createFix(80, 10)])).toBe(true);
    // 두 번째 → 세 번째가 5초에 200 m
    expect(areFixesConsistent([BASE, createFix(40, 5), createFix(240, 10)])).toBe(false);
    // 시각이 같거나 뒤로 감
    expect(areFixesConsistent([BASE, createFix(10, 5), createFix(20, 5)])).toBe(false);
    expect(areFixesConsistent([createFix(0, 10), createFix(10, 5)])).toBe(false);
  });

  it('areFixesConsistent: 이웃한 점 간격이 30초를 넘으면 맞지 않는다', () => {
    expect(ANCHOR_RESET_MAX_GAP_MS).toBe(30_000);
    expect(areFixesConsistent([BASE, createFix(20, 30)])).toBe(true);
    expect(areFixesConsistent([BASE, createFix(20, 30.001)])).toBe(false);
  });

  it('shouldResetAnchor: 서로 맞는 최근 점이 3개 이상일 때만', () => {
    const consistent = [createFix(0, 0), createFix(30, 5), createFix(60, 10)];

    expect(ANCHOR_RESET_CONSECUTIVE_FIXES).toBe(3);
    expect(shouldResetAnchor(consistent.slice(0, 2))).toBe(false);
    expect(shouldResetAnchor(consistent)).toBe(true);
    // 앞쪽의 튄 점은 최근 3개 밖이면 보지 않는다
    expect(shouldResetAnchor([createFix(5_000, -5), ...consistent])).toBe(true);
    expect(shouldResetAnchor([createFix(0, 0), createFix(30, 5), createFix(500, 10)])).toBe(false);
  });
});
