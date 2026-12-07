/** 계획 경로 위 현재 진행 상황 */
export interface RouteProgress {
  /** 출발점부터 경로를 따라 잰 진행 거리 (m) */
  distanceAlong: number;
  /** 현재 위치에서 경로까지의 최단 거리 (m) */
  distanceToRoute: number;
  /** 진행률 (0–1) */
  fraction: number;
  /** 남은 거리 (m) */
  remainingDistance: number;
  /** 남은 누적 상승 (m) */
  remainingAscent: number;
  /** 남은 누적 하강 (m) */
  remainingDescent: number;
  /** 남은 예상 시간 (초, 휴식 제외) */
  remainingDurationSeconds: number;
  /** 도착 예상 시각 (epoch ms) */
  arrivalMs: number;
  /** 진행 지점의 경로 지형 고도 (m, 양 끝 꼭짓점 고도의 선형 보간) */
  elevation: number;
}
