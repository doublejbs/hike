import { describe, expect, it } from 'vitest';
import type { LocationFix } from '@shared/model/LocationFix';
import { FieldReportPointSource } from '@mobile/model/FieldReportPointSource';
import {
  FIELD_REPORT_MAX_ACCURACY_METERS,
  FIELD_REPORT_MAX_FIX_AGE_MS,
  resolveFieldReportStartPoint,
} from '@mobile/util/FieldReportStartPoint';

const NOW = 1_800_000_000_000;
const CENTER = { lng: 127.01, lat: 37.65 };

const createFix = (overrides: Partial<LocationFix> = {}): LocationFix => ({
  lng: 126.98,
  lat: 37.66,
  accuracy: 12,
  timestampMs: NOW - 5_000,
  heading: null,
  altitude: null,
  ...overrides,
});

describe('resolveFieldReportStartPoint (모바일 제보 위치 선택, docs/MobileSpec.md 16)', () => {
  it('정확도 100 m 이내의 최근 위치가 있으면 그 위치', () => {
    expect(resolveFieldReportStartPoint({ fix: createFix(), nowMs: NOW, mapCenter: CENTER })).toEqual({
      point: { lng: 126.98, lat: 37.66 },
      source: FieldReportPointSource.LOCATION,
    });
    expect(
      resolveFieldReportStartPoint({
        fix: createFix({ accuracy: FIELD_REPORT_MAX_ACCURACY_METERS }),
        nowMs: NOW,
        mapCenter: CENTER,
      })?.source,
    ).toBe(FieldReportPointSource.LOCATION);
  });

  it('정확도가 100 m를 넘거나 오래된 위치·위치 없음이면 지도 가운데', () => {
    const expected = { point: CENTER, source: FieldReportPointSource.MAP_CENTER };

    expect(
      resolveFieldReportStartPoint({ fix: createFix({ accuracy: 100.5 }), nowMs: NOW, mapCenter: CENTER }),
    ).toEqual(expected);
    expect(
      resolveFieldReportStartPoint({
        fix: createFix({ timestampMs: NOW - FIELD_REPORT_MAX_FIX_AGE_MS - 1 }),
        nowMs: NOW,
        mapCenter: CENTER,
      }),
    ).toEqual(expected);
    expect(
      resolveFieldReportStartPoint({ fix: createFix({ accuracy: Number.NaN }), nowMs: NOW, mapCenter: CENTER }),
    ).toEqual(expected);
    expect(resolveFieldReportStartPoint({ fix: null, nowMs: NOW, mapCenter: CENTER })).toEqual(expected);
  });

  it('위치도 지도도 없으면 null (십자선으로 고른다)', () => {
    expect(resolveFieldReportStartPoint({ fix: null, nowMs: NOW, mapCenter: null })).toBeNull();
    expect(
      resolveFieldReportStartPoint({ fix: createFix({ accuracy: 500 }), nowMs: NOW, mapCenter: null }),
    ).toBeNull();
  });
});
