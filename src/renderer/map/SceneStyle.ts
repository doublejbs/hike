import type { Map as MaplibreMap } from 'maplibre-gl';
import { TRUNK_COLOR } from '@renderer/util/TreeAppearance';
import type { SceneBaseLook, SceneLook } from '@renderer/util/SceneLook';
import { areSceneLooksEqual, scaleHexColor } from '@renderer/util/SceneLook';
import { MapLayerId } from './MapLayerId';
import {
  BUILDING_COLOR,
  DEFAULT_LIGHT,
  DEFAULT_LIGHT_ANCHOR,
  DEFAULT_LIGHT_COLOR,
  DEFAULT_LIGHT_INTENSITY,
  DEFAULT_LIGHT_POSITION,
  HILLSHADE_EXAGGERATION,
  HILLSHADE_ILLUMINATION_ALTITUDE,
  HILLSHADE_ILLUMINATION_DIRECTION,
  SATELLITE_BRIGHTNESS_MAX,
  SATELLITE_SATURATION,
  SKY_DAY_COLOR,
  SKY_DAY_FOG_COLOR,
  SKY_DAY_FOG_GROUND_BLEND,
  SKY_DAY_HORIZON_COLOR,
  SKY_DAY_HORIZON_FOG_BLEND,
  SKY_ON,
  createTreeCrownColor,
} from './MapStyle';

/** 데이터 기반 색을 쓰는 수관 레이어 — 색 표현식이 바뀌면 타일 버킷을 다시 만든다 */
const TREE_CROWN_LAYERS = [MapLayerId.TREE_CROWN, MapLayerId.TREE_CROWN_TOP];
/** 지도마다 마지막으로 적용한 입체 색 계수 (스타일 기본값은 1) */
const appliedShades = new WeakMap<MaplibreMap, number>();

interface AppliedLook {
  look: SceneLook;
  isSkyOn: boolean;
}

/** 지도마다 마지막으로 적용한 장면 값. 같으면 스타일 갱신을 건너뛴다 (복원 시 지운다) */
const appliedLooks = new WeakMap<MaplibreMap, AppliedLook>();

/** 계획 화면 기본 스타일의 장면 값 (MapStyle 상수가 기준) */
export const SCENE_BASE_LOOK: SceneBaseLook = {
  skyColor: SKY_DAY_COLOR,
  horizonColor: SKY_DAY_HORIZON_COLOR,
  fogColor: SKY_DAY_FOG_COLOR,
  fogGroundBlend: SKY_DAY_FOG_GROUND_BLEND,
  horizonFogBlend: SKY_DAY_HORIZON_FOG_BLEND,
  rasterBrightnessMax: SATELLITE_BRIGHTNESS_MAX,
  rasterSaturation: SATELLITE_SATURATION,
  hillshadeExaggeration: HILLSHADE_EXAGGERATION,
  hillshadeDirection: HILLSHADE_ILLUMINATION_DIRECTION,
  hillshadeAltitude: HILLSHADE_ILLUMINATION_ALTITUDE,
  defaultLight: {
    anchor: DEFAULT_LIGHT_ANCHOR,
    position: DEFAULT_LIGHT_POSITION,
    color: DEFAULT_LIGHT_COLOR,
    intensity: DEFAULT_LIGHT_INTENSITY,
  },
};

const applyRasterAndHillshade = (map: MaplibreMap, look: SceneBaseLook): void => {
  if (map.getLayer(MapLayerId.SATELLITE)) {
    map.setPaintProperty(MapLayerId.SATELLITE, 'raster-brightness-max', look.rasterBrightnessMax);
    map.setPaintProperty(MapLayerId.SATELLITE, 'raster-saturation', look.rasterSaturation);
  }

  if (map.getLayer(MapLayerId.HILLSHADE)) {
    map.setPaintProperty(MapLayerId.HILLSHADE, 'hillshade-exaggeration', look.hillshadeExaggeration);
    map.setPaintProperty(MapLayerId.HILLSHADE, 'hillshade-illumination-direction', look.hillshadeDirection);
    map.setPaintProperty(MapLayerId.HILLSHADE, 'hillshade-illumination-altitude', look.hillshadeAltitude);
  }
};

/**
 * 나무·건물 색에 밝기 계수를 곱한다. 같은 계수(양자화 단계)면 아무것도 하지 않는다.
 * 수관은 데이터 기반 표현식이라 바꿀 때마다 재배치가 일어나므로 계수가 바뀔 때만 호출된다.
 */
const applyExtrusionShade = (map: MaplibreMap, shade: number): void => {
  if ((appliedShades.get(map) ?? 1) === shade) {
    return;
  }

  appliedShades.set(map, shade);

  const crownColor = createTreeCrownColor(shade);

  TREE_CROWN_LAYERS.forEach((layerId) => {
    if (map.getLayer(layerId)) {
      map.setPaintProperty(layerId, 'fill-extrusion-color', crownColor);
    }
  });

  if (map.getLayer(MapLayerId.TREE_TRUNK)) {
    map.setPaintProperty(MapLayerId.TREE_TRUNK, 'fill-extrusion-color', scaleHexColor(TRUNK_COLOR, shade));
  }

  if (map.getLayer(MapLayerId.BUILDING_EXTRUSION)) {
    map.setPaintProperty(MapLayerId.BUILDING_EXTRUSION, 'fill-extrusion-color', scaleHexColor(BUILDING_COLOR, shade));
  }
};

/**
 * 장면 값을 지도에 적용한다. 하늘은 하늘·안개 레이어가 켜져 있을 때만 바꾼다
 * (꺼져 있으면 useLayerControlSync가 둔 SKY_OFF를 유지).
 * 직전에 적용한 값과 같으면(예: 깊은 밤에 태양 방위만 바뀜) 아무것도 호출하지 않는다.
 */
export const applySceneLook = (map: MaplibreMap, look: SceneLook, isSkyOn: boolean): void => {
  const applied = appliedLooks.get(map);

  if (applied && applied.isSkyOn === isSkyOn && areSceneLooksEqual(applied.look, look)) {
    return;
  }

  appliedLooks.set(map, { look, isSkyOn });
  applyRasterAndHillshade(map, look);
  map.setLight(
    look.light
      ? {
          anchor: look.light.anchor,
          position: look.light.position,
          color: look.light.color,
          intensity: look.light.intensity,
        }
      : DEFAULT_LIGHT,
  );
  applyExtrusionShade(map, look.extrusionShade);

  if (isSkyOn) {
    map.setSky({
      ...SKY_ON,
      'sky-color': look.skyColor,
      'horizon-color': look.horizonColor,
      'fog-color': look.fogColor,
      'fog-ground-blend': look.fogGroundBlend,
      'horizon-fog-blend': look.horizonFogBlend,
    });
  }
};

/** 위성영상·음영기복·입체 광원·입체 색을 MapStyle 기본값으로 되돌린다 (하늘은 useLayerControlSync가 복원) */
export const restoreSceneLook = (map: MaplibreMap): void => {
  appliedLooks.delete(map);
  applyRasterAndHillshade(map, SCENE_BASE_LOOK);
  map.setLight(DEFAULT_LIGHT);
  applyExtrusionShade(map, 1);
};
