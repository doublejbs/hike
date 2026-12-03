import { DayPhase } from '@shared/model/DayPhase';
import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';

/** 시간대 표기 */
export const DAY_PHASE_LABEL: Record<DayPhase, string> = {
  [DayPhase.NIGHT]: '밤',
  [DayPhase.TWILIGHT]: '박명',
  [DayPhase.GOLDEN_HOUR]: '골든아워',
  [DayPhase.DAY]: '낮',
};

/** 날씨 효과 표기 */
export const WEATHER_EFFECT_LABEL: Record<WeatherEffectKind, string> = {
  [WeatherEffectKind.NONE]: '없음',
  [WeatherEffectKind.FOG]: '안개',
  [WeatherEffectKind.RAIN]: '비',
  [WeatherEffectKind.SNOW]: '눈',
};
