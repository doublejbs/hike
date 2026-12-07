import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { PositionOptions } from '@capacitor/geolocation';
import type { LocationPort, StopLocationWatch } from './port/LocationPort';
import { LocationPermissionResult } from './model/LocationPermissionResult';
import { LocationWatchErrorKind } from './model/LocationWatchErrorKind';
import { mapPositionToFix } from './util/LocationFixMapping';
import { mapPermissionStatus } from './util/LocationPermissionMapping';

/**
 * 앞화면 연속 감시 옵션 (docs/MobileSpec.md 12.1): 높은 정확도, 캐시된 위치 쓰지 않음, 최대 대기 없음(timeout 없음 —
 * 산에서 GPS를 다시 잡는 데 오래 걸려도 감시를 끊지 않는다).
 * Android 갱신 간격은 2초(최소 1초) — 걷는 속도에는 충분하고 배터리를 덜 쓴다.
 */
const WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  interval: 2_000,
  minimumUpdateInterval: 1_000,
};

/** 위치 권한 요청 (결과 종류만 돌려준다). 웹(개발용)은 감시할 때 브라우저가 묻는다 */
const requestPermission = async (): Promise<LocationPermissionResult> => {
  if (!Capacitor.isNativePlatform()) {
    return LocationPermissionResult.GRANTED;
  }

  try {
    const status = await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] });

    return mapPermissionStatus(status);
  } catch {
    // 기기 위치 서비스가 꺼져 있으면 요청 자체가 실패한다
    return LocationPermissionResult.UNAVAILABLE;
  }
};

const watch: LocationPort['watch'] = async (onFix, onError) => {
  const watchId = await Geolocation.watchPosition(WATCH_OPTIONS, (position, error) => {
    if (error !== undefined && error !== null) {
      onError(LocationWatchErrorKind.SIGNAL_LOST);

      return;
    }

    if (position === null) {
      return;
    }

    const fix = mapPositionToFix(position);

    if (fix !== null) {
      onFix(fix);
    }
  });

  let isStopped = false;

  const stop: StopLocationWatch = async () => {
    if (isStopped) {
      return;
    }

    isStopped = true;

    try {
      await Geolocation.clearWatch({ id: watchId });
    } catch {
      // 이미 끝난 감시는 무시한다
    }
  };

  return stop;
};

/** @capacitor/geolocation으로 만든 LocationPort */
export const createLocationAdapter = (): LocationPort => ({ requestPermission, watch });
