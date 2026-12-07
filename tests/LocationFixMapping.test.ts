import { describe, expect, it } from 'vitest';
import { mapPositionToFix, normalizeHeading } from '@mobile/util/LocationFixMapping';
import type { RawPosition } from '@mobile/util/LocationFixMapping';

const TIMESTAMP_MS = Date.UTC(2026, 11, 7, 1, 0);

const createPosition = (coords: Partial<RawPosition['coords']> = {}, timestamp = TIMESTAMP_MS): RawPosition => ({
  timestamp,
  coords: { latitude: 37.5, longitude: 127.1, accuracy: 12, ...coords },
});

describe('normalizeHeading (진행 방향)', () => {
  it('0–360° 안의 값은 그대로, 360° 이상은 한 바퀴를 뺀다', () => {
    expect(normalizeHeading(0)).toBe(0);
    expect(normalizeHeading(90)).toBe(90);
    expect(normalizeHeading(359.5)).toBe(359.5);
    expect(normalizeHeading(360)).toBe(0);
    expect(normalizeHeading(450)).toBe(90);
  });

  it('모름(-1)·음수는 null', () => {
    expect(normalizeHeading(-1)).toBeNull();
    expect(normalizeHeading(-0.5)).toBeNull();
  });

  it('없거나 숫자가 아니면 null', () => {
    expect(normalizeHeading(null)).toBeNull();
    expect(normalizeHeading(undefined)).toBeNull();
    expect(normalizeHeading(Number.NaN)).toBeNull();
    expect(normalizeHeading(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('mapPositionToFix (위치 플러그인 → LocationFix)', () => {
  it('좌표·정확도·시각·고도·방향을 옮긴다', () => {
    expect(mapPositionToFix(createPosition({ altitude: 830, heading: 90 }))).toEqual({
      lng: 127.1,
      lat: 37.5,
      accuracy: 12,
      timestampMs: TIMESTAMP_MS,
      heading: 90,
      altitude: 830,
    });
  });

  it('방향이 모름(-1)이면 null, 고도가 없거나 숫자가 아니면 null', () => {
    const fix = mapPositionToFix(createPosition({ altitude: null, heading: -1 }));

    expect(fix?.heading).toBeNull();
    expect(fix?.altitude).toBeNull();
    expect(mapPositionToFix(createPosition())?.altitude).toBeNull();
    expect(mapPositionToFix(createPosition({ altitude: Number.NaN }))?.altitude).toBeNull();
  });

  it('범위 끝 좌표(위도 ±90°, 경도 ±180°)와 정확도 0은 받는다', () => {
    expect(mapPositionToFix(createPosition({ latitude: 90, longitude: 180, accuracy: 0 }))).not.toBeNull();
    expect(mapPositionToFix(createPosition({ latitude: -90, longitude: -180 }))).not.toBeNull();
  });

  it('위도·경도가 범위를 벗어나거나 정확도가 음수면 버린다', () => {
    expect(mapPositionToFix(createPosition({ latitude: 91 }))).toBeNull();
    expect(mapPositionToFix(createPosition({ latitude: -90.1 }))).toBeNull();
    expect(mapPositionToFix(createPosition({ longitude: 180.1 }))).toBeNull();
    expect(mapPositionToFix(createPosition({ longitude: -181 }))).toBeNull();
    expect(mapPositionToFix(createPosition({ accuracy: -1 }))).toBeNull();
  });

  it('좌표·정확도·시각이 유한한 숫자가 아니면 버린다', () => {
    expect(mapPositionToFix(createPosition({ latitude: Number.NaN }))).toBeNull();
    expect(mapPositionToFix(createPosition({ longitude: Number.POSITIVE_INFINITY }))).toBeNull();
    expect(mapPositionToFix(createPosition({ accuracy: Number.NaN }))).toBeNull();
    expect(mapPositionToFix(createPosition({}, Number.NaN))).toBeNull();
    expect(mapPositionToFix(createPosition({}, Number.NEGATIVE_INFINITY))).toBeNull();
  });
});
