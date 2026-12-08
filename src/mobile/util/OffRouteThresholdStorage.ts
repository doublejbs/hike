import { parseOffRouteThreshold } from '@shared/domain/field/OffRouteDetector';
import type { DeviceStorage } from '@mobile/util/DeviceStorage';

/** 이탈 기준(m)을 기기에 저장하는 키 — 계정 설정과 별개 (docs/MobileSpec.md 12.4) */
export const OFF_ROUTE_THRESHOLD_STORAGE_KEY = 'ridgeline.mobile.off-route-threshold.v1';

/** 저장된 이탈 기준. 없거나 허용값(30·50·100)이 아니면 기본값 */
export const loadOffRouteThreshold = (storage: DeviceStorage | null): number => {
  if (storage === null) {
    return parseOffRouteThreshold(null);
  }

  try {
    const raw = storage.getItem(OFF_ROUTE_THRESHOLD_STORAGE_KEY);

    return parseOffRouteThreshold(raw);
  } catch {
    return parseOffRouteThreshold(null);
  }
};

/** 이탈 기준을 저장한다 (허용값으로 맞춘 값을 저장하고 돌려준다). 저장에 실패해도 화면 값은 바뀐다 */
export const saveOffRouteThreshold = (storage: DeviceStorage | null, thresholdMeters: number): number => {
  const value = parseOffRouteThreshold(thresholdMeters);

  if (storage === null) {
    return value;
  }

  try {
    storage.setItem(OFF_ROUTE_THRESHOLD_STORAGE_KEY, String(value));
  } catch {
    // 저장 공간이 없거나 막힘
  }

  return value;
};
