import type { WeatherEffectKind } from './WeatherEffectKind';

/** 지도에 그릴 날씨 효과 */
export interface WeatherEffect {
  kind: WeatherEffectKind;
  /** 세기 (0–1). 효과 없음이면 0 */
  intensity: number;
}
