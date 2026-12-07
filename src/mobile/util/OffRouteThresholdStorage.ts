import { parseOffRouteThreshold } from '@shared/domain/field/OffRouteDetector';

/** 이탈 기준(m)을 기기에 저장하는 키 — 계정 설정과 별개 (docs/MobileSpec.md 12.4) */
export const OFF_ROUTE_THRESHOLD_STORAGE_KEY = 'ridgeline.mobile.off-route-threshold.v1';

/** 읽기·쓰기에 쓰는 저장소 모양 (실제 앱: localStorage, 테스트: 대역) */
export type ThresholdStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** 앱의 localStorage. 쓸 수 없으면 null (저장 없이 기본값으로 동작) */
export const getThresholdStorage = (): ThresholdStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

/** 저장된 이탈 기준. 없거나 허용값(30·50·100)이 아니면 기본값 */
export const loadOffRouteThreshold = (storage: ThresholdStorage | null): number => {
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
export const saveOffRouteThreshold = (storage: ThresholdStorage | null, thresholdMeters: number): number => {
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
