/** 위치 권한 요청 결과 (LocationPort.requestPermission) */
export enum LocationPermissionResult {
  /** 정확한 위치 허용 */
  GRANTED = 'granted',
  /** 대략적 위치만 허용 (Android) — 경로 진행을 계산할 수 없다 */
  APPROXIMATE_ONLY = 'approximate-only',
  /** 거부 */
  DENIED = 'denied',
  /** 요청 자체가 실패 (기기의 위치 서비스가 꺼져 있음) */
  UNAVAILABLE = 'unavailable',
}
