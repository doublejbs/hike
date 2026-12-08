import { MobileMapViewMode } from '@mobile/model/MobileMapViewMode';
import type { DeviceStorage } from '@mobile/util/DeviceStorage';

/** 지도 2D/3D 선택을 기기에 저장하는 키 (docs/MobileSpec.md 15.1) */
export const MAP_VIEW_MODE_STORAGE_KEY = 'ridgeline.mobile.map-3d.v1';

const TERRAIN_3D_VALUE = '1';
const FLAT_2D_VALUE = '0';

/** 저장된 보기 방식. "1"만 3D — 없거나 읽을 수 없거나 이상한 값이면 2D */
export const loadMapViewMode = (storage: DeviceStorage | null): MobileMapViewMode => {
  if (storage === null) {
    return MobileMapViewMode.FLAT_2D;
  }

  try {
    const raw = storage.getItem(MAP_VIEW_MODE_STORAGE_KEY);

    return raw === TERRAIN_3D_VALUE ? MobileMapViewMode.TERRAIN_3D : MobileMapViewMode.FLAT_2D;
  } catch {
    return MobileMapViewMode.FLAT_2D;
  }
};

/** 보기 방식을 저장한다 (3D "1", 2D "0"). 저장에 실패해도 화면 값은 바뀐다 */
export const saveMapViewMode = (storage: DeviceStorage | null, mode: MobileMapViewMode): void => {
  if (storage === null) {
    return;
  }

  try {
    storage.setItem(
      MAP_VIEW_MODE_STORAGE_KEY,
      mode === MobileMapViewMode.TERRAIN_3D ? TERRAIN_3D_VALUE : FLAT_2D_VALUE,
    );
  } catch {
    // 저장 공간이 없거나 막힘
  }
};
