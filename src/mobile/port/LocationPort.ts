import type { LocationFix } from '@shared/model/LocationFix';
import type { LocationPermissionResult } from '@mobile/model/LocationPermissionResult';
import type { LocationWatchErrorKind } from '@mobile/model/LocationWatchErrorKind';

/** 위치 감시를 멈추는 함수 (이미 멈췄으면 아무것도 하지 않는다) */
export type StopLocationWatch = () => Promise<void>;

/**
 * 앞화면 위치 감시 포트 (실제 앱: @capacitor/geolocation — LocationAdapter, 테스트: 대역).
 * 플랫폼 타입을 드러내지 않고 공용 LocationFix와 결과·오류 종류만 넘긴다(화면 문구는 HikingDisplay).
 */
export interface LocationPort {
  /** 위치 권한을 요청한다. 대략적 위치만 허용이면 APPROXIMATE_ONLY, 위치 서비스가 꺼져 요청이 실패하면 UNAVAILABLE */
  requestPermission: () => Promise<LocationPermissionResult>;
  /** 높은 정확도로 연속 감시한다 */
  watch: (
    onFix: (fix: LocationFix) => void,
    onError: (kind: LocationWatchErrorKind) => void,
  ) => Promise<StopLocationWatch>;
}
