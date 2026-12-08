import { describe, expect, it } from 'vitest';
import { MobileMapViewMode } from '@mobile/model/MobileMapViewMode';
import { MAP_VIEW_MODE_STORAGE_KEY, loadMapViewMode, saveMapViewMode } from '@mobile/util/MapViewModeStorage';
import type { DeviceStorage } from '@mobile/util/DeviceStorage';

const createMemoryStorage = (
  initial: Record<string, string> = {},
): DeviceStorage & { values: Map<string, string> } => {
  const values = new Map(Object.entries(initial));

  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
};

const createBrokenStorage = (): DeviceStorage => ({
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
});

describe('지도 2D/3D 기기 저장 (docs/MobileSpec.md 15.1)', () => {
  it('저장 키는 버전이 붙은 모바일 전용 키', () => {
    expect(MAP_VIEW_MODE_STORAGE_KEY).toBe('ridgeline.mobile.map-3d.v1');
  });

  it('저장값이 없거나 저장소가 없으면 2D', () => {
    expect(loadMapViewMode(createMemoryStorage())).toBe(MobileMapViewMode.FLAT_2D);
    expect(loadMapViewMode(null)).toBe(MobileMapViewMode.FLAT_2D);
  });

  it('"1"이면 3D, "0"이면 2D', () => {
    expect(loadMapViewMode(createMemoryStorage({ [MAP_VIEW_MODE_STORAGE_KEY]: '1' }))).toBe(
      MobileMapViewMode.TERRAIN_3D,
    );
    expect(loadMapViewMode(createMemoryStorage({ [MAP_VIEW_MODE_STORAGE_KEY]: '0' }))).toBe(
      MobileMapViewMode.FLAT_2D,
    );
  });

  it('이상한 값은 2D', () => {
    for (const raw of ['', 'true', '3d', '2', ' 1x', '{"on":1}']) {
      expect(loadMapViewMode(createMemoryStorage({ [MAP_VIEW_MODE_STORAGE_KEY]: raw }))).toBe(
        MobileMapViewMode.FLAT_2D,
      );
    }
  });

  it('쓰기: 3D는 "1", 2D는 "0"으로 저장하고 다시 읽으면 같다', () => {
    const storage = createMemoryStorage();

    saveMapViewMode(storage, MobileMapViewMode.TERRAIN_3D);
    expect(storage.values.get(MAP_VIEW_MODE_STORAGE_KEY)).toBe('1');
    expect(loadMapViewMode(storage)).toBe(MobileMapViewMode.TERRAIN_3D);

    saveMapViewMode(storage, MobileMapViewMode.FLAT_2D);
    expect(storage.values.get(MAP_VIEW_MODE_STORAGE_KEY)).toBe('0');
    expect(loadMapViewMode(storage)).toBe(MobileMapViewMode.FLAT_2D);
  });

  it('저장소가 막혀도 예외 없이 동작한다 (읽기는 2D, 쓰기는 무시)', () => {
    const storage = createBrokenStorage();

    expect(loadMapViewMode(storage)).toBe(MobileMapViewMode.FLAT_2D);
    expect(() => saveMapViewMode(storage, MobileMapViewMode.TERRAIN_3D)).not.toThrow();
    expect(() => saveMapViewMode(null, MobileMapViewMode.TERRAIN_3D)).not.toThrow();
  });
});
