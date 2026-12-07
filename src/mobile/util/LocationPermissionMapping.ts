import { LocationPermissionResult } from '@mobile/model/LocationPermissionResult';

/** 위치 플러그인 권한 상태의 모양 (Capacitor PermissionStatus와 같은 필드만 — 플랫폼 타입에 묶이지 않게) */
export interface RawLocationPermissionStatus {
  location: string;
  coarseLocation: string;
}

const GRANTED = 'granted';

/** 플러그인 권한 상태 → 결과. 정확한 위치가 없고 대략적 위치만 허용이면 APPROXIMATE_ONLY */
export const mapPermissionStatus = (status: RawLocationPermissionStatus): LocationPermissionResult => {
  if (status.location === GRANTED) {
    return LocationPermissionResult.GRANTED;
  }

  if (status.coarseLocation === GRANTED) {
    return LocationPermissionResult.APPROXIMATE_ONLY;
  }

  return LocationPermissionResult.DENIED;
};
