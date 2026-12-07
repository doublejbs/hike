import { describe, expect, it } from 'vitest';
import { computeDistance } from '@shared/domain/geo/GeoMath';
import {
  ACCURACY_CIRCLE_STEPS,
  buildAccuracyCircle,
  createEmptyAccuracyCircle,
} from '@mobile/util/HikingMapGeometry';

describe('buildAccuracyCircle (정확도 원)', () => {
  it('중심에서 반지름만큼 떨어진 닫힌 고리 (꼭짓점 48개 + 닫는 점)', () => {
    const center = { lng: 127, lat: 37.5 };
    const collection = buildAccuracyCircle(center, 30);
    const ring = collection.features[0]?.geometry.coordinates[0] ?? [];

    expect(collection.features).toHaveLength(1);
    expect(ring).toHaveLength(ACCURACY_CIRCLE_STEPS + 1);
    expect(ring[0]).toEqual(ring[ring.length - 1]);

    for (const [lng, lat] of ring) {
      expect(computeDistance(center, { lng: lng ?? 0, lat: lat ?? 0 })).toBeCloseTo(30, 0);
    }
  });

  it('고위도에서도 경도 축척을 반영해 원 모양을 유지한다', () => {
    const center = { lng: 20, lat: 70 };
    const ring = buildAccuracyCircle(center, 100).features[0]?.geometry.coordinates[0] ?? [];

    for (const [lng, lat] of ring) {
      expect(computeDistance(center, { lng: lng ?? 0, lat: lat ?? 0 })).toBeCloseTo(100, -1);
    }
  });

  it('꼭짓점 수를 바꿀 수 있다', () => {
    const ring = buildAccuracyCircle({ lng: 127, lat: 37 }, 10, 8).features[0]?.geometry.coordinates[0] ?? [];

    expect(ring).toHaveLength(9);
  });

  it('반지름이 0 이하이거나 숫자가 아니면 빈 컬렉션', () => {
    expect(buildAccuracyCircle({ lng: 127, lat: 37 }, 0).features).toHaveLength(0);
    expect(buildAccuracyCircle({ lng: 127, lat: 37 }, -5).features).toHaveLength(0);
    expect(buildAccuracyCircle({ lng: 127, lat: 37 }, Number.NaN).features).toHaveLength(0);
    expect(buildAccuracyCircle({ lng: 127, lat: 37 }, Number.POSITIVE_INFINITY).features).toHaveLength(0);
  });

  it('중심 좌표가 숫자가 아니면 빈 컬렉션', () => {
    expect(buildAccuracyCircle({ lng: Number.NaN, lat: 37 }, 10).features).toHaveLength(0);
    expect(buildAccuracyCircle({ lng: 127, lat: Number.NaN }, 10).features).toHaveLength(0);
  });

  it('빈 정확도 원은 FeatureCollection', () => {
    expect(createEmptyAccuracyCircle()).toEqual({ type: 'FeatureCollection', features: [] });
  });
});
