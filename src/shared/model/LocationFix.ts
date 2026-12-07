/** 기기에서 받은 위치 측정값 한 개 */
export interface LocationFix {
  lng: number;
  lat: number;
  /** 수평 정확도 반경 (m) */
  accuracy: number;
  /** 측정 시각 (epoch ms) */
  timestampMs: number;
  /** 진행 방향 (북 0°, 시계방향). 기기가 주지 않으면 null */
  heading: number | null;
  /** 고도 (m). 기기가 주지 않으면 null */
  altitude: number | null;
}
