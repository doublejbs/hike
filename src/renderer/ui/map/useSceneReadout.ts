import { WeatherEffectKind } from '@shared/model/WeatherEffectKind';
import { resolveDayPhase } from '@shared/domain/scene/SceneLighting';
import { DAY_PHASE_LABEL, WEATHER_EFFECT_LABEL } from '@renderer/data/SceneCatalog';
import { LayerId } from '@renderer/model/LayerId';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useSceneStore } from '@renderer/state/SceneStore';

const PERCENT = 100;

interface SceneReadout {
  /** 시간대 조명이 켜져 있고 태양 위치를 알 때만 */
  sun: { phaseLabel: string; altitude: number } | null;
  /** 날씨 효과가 켜져 있고 효과가 있을 때만 */
  weather: { label: string; intensityPercent: number } | null;
}

/** HUD용 장면(시간대·태양 고도·날씨) 계기 값 */
export const useSceneReadout = (): SceneReadout => {
  const isLightingOn = useLayerStore((state) => state.visibility[LayerId.SCENE_LIGHTING]);
  const isWeatherOn = useLayerStore((state) => state.visibility[LayerId.WEATHER_EFFECT]);
  const sun = useSceneStore((state) => state.sun);
  const weatherEffect = useSceneStore((state) => state.weatherEffect);

  return {
    sun:
      isLightingOn && sun
        ? { phaseLabel: DAY_PHASE_LABEL[resolveDayPhase(sun.altitude)], altitude: sun.altitude }
        : null,
    weather:
      isWeatherOn && weatherEffect.kind !== WeatherEffectKind.NONE
        ? {
            label: WEATHER_EFFECT_LABEL[weatherEffect.kind],
            intensityPercent: Math.round(weatherEffect.intensity * PERCENT),
          }
        : null,
  };
};
