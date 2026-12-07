import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OFF_ROUTE_THRESHOLD_METERS,
  OFF_ROUTE_THRESHOLD_OPTIONS,
} from '@shared/domain/field/OffRouteDetector';
import {
  OFF_ROUTE_THRESHOLD_STORAGE_KEY,
  loadOffRouteThreshold,
  saveOffRouteThreshold,
} from '@mobile/util/OffRouteThresholdStorage';
import type { ThresholdStorage } from '@mobile/util/OffRouteThresholdStorage';

const createMemoryStorage = (
  initial: Record<string, string> = {},
): ThresholdStorage & { values: Map<string, string> } => {
  const values = new Map(Object.entries(initial));

  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
};

const createBrokenStorage = (): ThresholdStorage => ({
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
});

describe('이탈 기준 기기 저장', () => {
  it('저장 키는 버전이 붙은 모바일 전용 키', () => {
    expect(OFF_ROUTE_THRESHOLD_STORAGE_KEY).toBe('ridgeline.mobile.off-route-threshold.v1');
  });

  it('저장값이 없거나 저장소가 없으면 기본값', () => {
    expect(loadOffRouteThreshold(createMemoryStorage())).toBe(DEFAULT_OFF_ROUTE_THRESHOLD_METERS);
    expect(loadOffRouteThreshold(null)).toBe(DEFAULT_OFF_ROUTE_THRESHOLD_METERS);
  });

  it('허용값(30·50·100)은 저장 → 읽기가 같다', () => {
    for (const meters of OFF_ROUTE_THRESHOLD_OPTIONS) {
      const storage = createMemoryStorage();

      expect(saveOffRouteThreshold(storage, meters)).toBe(meters);
      expect(storage.values.get(OFF_ROUTE_THRESHOLD_STORAGE_KEY)).toBe(String(meters));
      expect(loadOffRouteThreshold(storage)).toBe(meters);
    }
  });

  it('허용값이 아닌 저장값·깨진 값은 기본값', () => {
    for (const raw of ['70', 'abc', '', '-30', 'NaN', '{"m":30}']) {
      expect(loadOffRouteThreshold(createMemoryStorage({ [OFF_ROUTE_THRESHOLD_STORAGE_KEY]: raw }))).toBe(
        DEFAULT_OFF_ROUTE_THRESHOLD_METERS,
      );
    }
  });

  it('저장된 문자열을 그대로 해석한다 (앞뒤 공백 허용)', () => {
    expect(loadOffRouteThreshold(createMemoryStorage({ [OFF_ROUTE_THRESHOLD_STORAGE_KEY]: '100' }))).toBe(100);
    expect(loadOffRouteThreshold(createMemoryStorage({ [OFF_ROUTE_THRESHOLD_STORAGE_KEY]: ' 30 ' }))).toBe(30);
  });

  it('허용값이 아닌 값을 저장하려 하면 기본값으로 맞춰 저장한다', () => {
    const storage = createMemoryStorage();

    expect(saveOffRouteThreshold(storage, 75)).toBe(DEFAULT_OFF_ROUTE_THRESHOLD_METERS);
    expect(storage.values.get(OFF_ROUTE_THRESHOLD_STORAGE_KEY)).toBe(
      String(DEFAULT_OFF_ROUTE_THRESHOLD_METERS),
    );
  });

  it('저장소가 막혀도 예외 없이 동작한다 (읽기는 기본값, 쓰기는 고른 값 반환)', () => {
    const storage = createBrokenStorage();

    expect(loadOffRouteThreshold(storage)).toBe(DEFAULT_OFF_ROUTE_THRESHOLD_METERS);
    expect(saveOffRouteThreshold(storage, 100)).toBe(100);
  });
});
