export interface RouteStats {
  /** 수평 거리 (m) */
  distance: number;
  /** 누적 상승 (m) */
  ascent: number;
  /** 누적 하강 (m, 양수) */
  descent: number;
  maxElevation: number;
  minElevation: number;
  /** 평균 절대 경사 (%, 0–) */
  averageGrade: number;
  /** 최대 절대 경사 (%) */
  maxGrade: number;
  /** Tobler 기준 예상 이동 시간 (초, 휴식 제외) */
  durationSeconds: number;
}
