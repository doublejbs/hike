import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { computeSceneLighting } from '@shared/domain/scene/SceneLighting';
import { LayerId } from '@renderer/model/LayerId';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useSceneStore } from '@renderer/state/SceneStore';
import { useTreeSpriteStore } from '@renderer/state/TreeSpriteStore';
import { resolveFogAmount, resolveSceneLook } from '@renderer/util/SceneLook';
import { NEUTRAL_SPRITE_LIGHTING, resolveTreeSpriteLighting } from '@renderer/util/TreeSpriteLighting';
import { isMapRegistered } from './MapRegistry';
import { SCENE_BASE_LOOK, applySceneLook, restoreSceneLook } from './SceneStyle';

/** 장면 조명·날씨가 지도 스타일을 맡는 중인지 (가상 등산 중 + 시간대 조명 또는 날씨 효과 켜짐) */
export const useIsSceneStyleEngaged = (): boolean => {
  const isActive = useFlythroughStore((state) => state.isActive);
  const isLightingOn = useLayerStore((state) => state.visibility[LayerId.SCENE_LIGHTING]);
  const isWeatherOn = useLayerStore((state) => state.visibility[LayerId.WEATHER_EFFECT]);

  return isActive && (isLightingOn || isWeatherOn);
};

/**
 * 시간대 조명(하늘·지평선·안개 색, 위성영상 밝기·채도, 음영기복·입체 광원)과 날씨(운량 → 그림자, 안개 강화)를 적용한다.
 * SceneStore의 태양 위치는 이미 스로틀되어 있으므로 바뀔 때마다 그대로 반영한다.
 * 가상 등산 종료·토글 끔 시 MapStyle 기본값으로 되돌린다.
 */
export const useSceneLightingSync = (map: MaplibreMap | null): void => {
  const isEngaged = useIsSceneStyleEngaged();
  const isLightingOn = useLayerStore((state) => state.visibility[LayerId.SCENE_LIGHTING]);
  const isWeatherOn = useLayerStore((state) => state.visibility[LayerId.WEATHER_EFFECT]);
  const isSkyOn = useLayerStore((state) => state.visibility[LayerId.SKY]);
  const sun = useSceneStore((state) => state.sun);
  const forecastHour = useSceneStore((state) => state.forecastHour);
  const weatherEffect = useSceneStore((state) => state.weatherEffect);

  useEffect(() => {
    if (!map || !isEngaged) {
      return undefined;
    }

    return () => {
      // 나무 스프라이트는 지도 스타일이 아니라 셰이더 uniform이라 지도와 관계없이 되돌린다
      useTreeSpriteStore.getState().setLighting(NEUTRAL_SPRITE_LIGHTING);

      // 언마운트 시 지도가 먼저 제거되면 복원할 대상이 없다. 그 외 오류는 숨기지 않는다
      if (!isMapRegistered(map)) {
        return;
      }

      restoreSceneLook(map);
    };
  }, [map, isEngaged]);

  useEffect(() => {
    if (!map || !isEngaged) {
      return;
    }

    const cloudCover = isWeatherOn ? (forecastHour?.cloudCover ?? 0) : 0;
    const lighting = isLightingOn && sun ? computeSceneLighting({ sun, cloudCover }) : null;
    const fog = isWeatherOn ? resolveFogAmount(weatherEffect) : 0;

    const look = resolveSceneLook({ lighting, sun, cloudCover, fog }, SCENE_BASE_LOOK);

    applySceneLook(map, look, isSkyOn);
    // 나무 스프라이트: 입체와 같은 밝기 계수, 골든아워에는 지평선 색조를 약하게 (조명이 꺼져 있으면 색조 없음).
    // 스토어에만 쓰고 React로는 구독하지 않는다 — TreeSpriteController가 subscribe로 받아 셰이더에 넘기고 다시 그린다
    useTreeSpriteStore.getState().setLighting(
      resolveTreeSpriteLighting({
        shade: look.extrusionShade,
        horizonColor: look.horizonColor,
        sunAltitude: lighting && sun ? sun.altitude : null,
      }),
    );
  }, [map, isEngaged, isLightingOn, isWeatherOn, isSkyOn, sun, forecastHour, weatherEffect]);
};
