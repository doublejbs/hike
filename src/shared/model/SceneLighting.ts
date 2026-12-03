import type { DayPhase } from './DayPhase';

/** 태양 위치 (도 단위) */
export interface SunPosition {
  /** 고도: 지평선 0°, 천정 90°, 지평선 아래 음수 */
  altitude: number;
  /** 방위: 북 0°, 동 90°, 남 180°, 서 270° (0 이상 360 미만) */
  azimuth: number;
}

/** 지도 스타일에 적용할 조명 값 */
export interface SceneLighting {
  phase: DayPhase;
  /** `#rrggbb` */
  skyColor: string;
  horizonColor: string;
  fogColor: string;
  /** 위성영상 밝기 상한 (0–1). 낮 1 */
  brightness: number;
  /** 위성영상 채도 보정 (-1–0). 낮 0, 밤으로 갈수록 음수 */
  saturation: number;
  /** 음영기복 광원 방위 (도, 북 0° 시계 방향) */
  hillshadeDirection: number;
  /** 음영 세기 (0–1). 해가 낮을수록·맑을수록 강함, 밤에는 약함 */
  shadowStrength: number;
}
