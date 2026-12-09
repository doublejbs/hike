import type {
  ExpressionSpecification,
  FillExtrusionLayerSpecification,
  LightSpecification,
  SkySpecification,
  StyleSpecification,
} from 'maplibre-gl';
import { GradeBand } from '@shared/model/GradeBand';
import { GRADE_BAND_META, OBJECT_TYPE_META } from '@renderer/data/ObjectCatalog';
import { LightAnchor } from '@renderer/model/LightAnchor';
import { ObjectType } from '@renderer/model/ObjectType';
import { TreePart } from '@renderer/model/TreePart';
import { TRUNK_COLOR } from '@renderer/util/TreeAppearance';
import { createBaseMapSource, createPlaceLabelLayers, createStandardMapLayers } from './BaseMapLayers';
import { createEmptyCollection } from './FeatureBuilders';
import { createFieldReportLayers, createFieldReportSource } from './FieldReportLayers';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';
import { PHOTO_IMAGE_ID } from './PoiImages';
import { TrailEndpoint } from './TrailEndpoint';

/**
 * Esri World Imagery 타일 URL 템플릿 (장면 나무 색 샘플링도 같은 타일을 쓴다).
 * `blankTile=false`: 그 확대 수준에 영상이 없는 곳(제주 등)에서 "Map data not yet available" 안내 그림 대신 404를 받는다 —
 * 그러면 MapLibre가 이미 받은 낮은 확대 수준 타일을 늘려서 그린다
 */
export const SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false';
/** 지형·음영기복 DEM 타일 (Terrarium — 모바일 오프라인 팩도 같은 주소에서 받는다) */
export const TERRARIUM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/** 지도 글리프 주소 템플릿 (모바일 오프라인 팩도 같은 주소에서 받는다) */
export const GLYPHS_URL = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf';
/** demotiles에서 200을 돌려주는 것을 확인한 폰트 스택 (한글은 MapLibre가 로컬 폰트로 그린다) */
export const LABEL_FONT = ['Noto Sans Regular'];

/** 동서트레일 선 색 (주황 단색 — 등산로 등급 색·경로 파랑과 구분) */
const EAST_WEST_TRAIL_COLOR = '#FF8A3D';
/** 클릭 판정용 투명 선 폭 (px) — 등산로·동서트레일 공통 */
const HIT_LINE_WIDTH = 14;
/** 동서트레일 구간 번호 글자를 그리기 시작하는 줌 */
const EAST_WEST_TRAIL_LABEL_MIN_ZOOM = 9;

/** 현장 사진 클러스터: 이 줌을 넘으면 개별 핀으로 풀린다 */
const PHOTO_CLUSTER_MAX_ZOOM = 16;
/** 클러스터 병합 반경 (px) */
const PHOTO_CLUSTER_RADIUS = 42;
const PHOTO_COLOR = OBJECT_TYPE_META[ObjectType.PHOTO].color;
const IS_CLUSTER: ExpressionSpecification = ['has', 'point_count'];
/** 고른 등산로 끝점 표시 (F26) — 선택 강조 점(SELECTION_POINT)과 구분한다 */
const IS_TRAIL_ENDPOINT: ExpressionSpecification = ['has', 'endpoint'];
/** 끝점 원 색: 시작은 성공(초록), 끝은 위험(빨강) — Blueprint 다크 팔레트 */
const TRAIL_START_COLOR = '#238551';
const TRAIL_END_COLOR = '#CD4246';
/** 탈출로 점선·하산 지점 이름 색 (F28): 경로 탭 탈출로 섹션 강조색과 같은 경고 밝은 주황(토큰 --warning-bright) */
const ESCAPE_ROUTE_COLOR = '#EC9A3C';
/** 하산 지점 원 색 (F28): 성공 초록 — 끝점(F26) 색과 값은 같아도 뜻이 달라 따로 둔다 */
const ESCAPE_EXIT_COLOR = '#238551';
/** 탈출로 점선 무늬 (선 폭 배수) */
const ESCAPE_ROUTE_DASH = [1.6, 1.2];
/** 급경사 구간 선 색 (F29): 고도 프로파일 차트의 급경사 색과 같다 */
const STEEP_SECTION_COLOR = GRADE_BAND_META[GradeBand.SEVERE].color;
/** 급경사 구간 선 폭 (경로 선보다 굵게), 고른 구간은 더 굵게 */
const STEEP_SECTION_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 4, 14, 6, 17, 9];
const STEEP_SECTION_SELECTED_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 7, 14, 10, 17, 14];
/** 비교 계획 경로 색 (F29): 중립 회청색 (Blueprint gray4) */
const COMPARE_ROUTE_COLOR = '#8F99A8';
const COMPARE_ROUTE_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 1.6, 14, 2.4, 17, 3.4];
/** 비교 계획 점선 무늬 (선 폭 배수) */
const COMPARE_ROUTE_DASH = [2, 2];

export const SATELLITE_ATTRIBUTION = 'Esri, Maxar, Earthstar Geographics';
export const DEM_ATTRIBUTION = 'Mapzen / AWS Terrain Tiles';

/** 낮 시간 대기: 위성영상과 자연스럽게 이어지는 옅은 연무 */
export const SKY_DAY_COLOR = '#5d86b5';
export const SKY_DAY_HORIZON_COLOR = '#c4d0dc';
export const SKY_DAY_FOG_COLOR = '#aab8c6';
export const SKY_DAY_FOG_GROUND_BLEND = 0.72;
export const SKY_DAY_HORIZON_FOG_BLEND = 0.55;

export const SKY_ON: SkySpecification = {
  'sky-color': SKY_DAY_COLOR,
  'horizon-color': SKY_DAY_HORIZON_COLOR,
  'fog-color': SKY_DAY_FOG_COLOR,
  'fog-ground-blend': SKY_DAY_FOG_GROUND_BLEND,
  'horizon-fog-blend': SKY_DAY_HORIZON_FOG_BLEND,
  'sky-horizon-blend': 0.65,
  'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 10, 1, 13, 0],
};

/** 위성영상 기본 보정 — 가상 등산 장면 조명이 바꿨다가 이 값으로 되돌린다 */
export const SATELLITE_SATURATION = -0.12;
export const SATELLITE_BRIGHTNESS_MAX = 0.94;
/** 음영기복 기본값 (광원 방위·고도는 스타일 스펙 기본값을 명시) — 장면 조명 복원 기준 */
export const HILLSHADE_EXAGGERATION = 0.28;
export const HILLSHADE_ILLUMINATION_DIRECTION = 335;
export const HILLSHADE_ILLUMINATION_ALTITUDE = 45;
/** 입체(fill-extrusion) 기본 광원 (스타일 스펙 기본값) — 장면 조명 복원 기준 */
export const DEFAULT_LIGHT_ANCHOR = LightAnchor.VIEWPORT;
/** [거리, 방위, 극각] */
export const DEFAULT_LIGHT_POSITION: [number, number, number] = [1.15, 210, 30];
export const DEFAULT_LIGHT_COLOR = '#ffffff';
export const DEFAULT_LIGHT_INTENSITY = 0.5;
export const DEFAULT_LIGHT: LightSpecification = {
  anchor: DEFAULT_LIGHT_ANCHOR,
  position: DEFAULT_LIGHT_POSITION,
  color: DEFAULT_LIGHT_COLOR,
  intensity: DEFAULT_LIGHT_INTENSITY,
};

/** 장면 입체 레이어: 이보다 멀리(작은 줌)에서는 그리지 않는다 */
const TREE_CROWN_MIN_ZOOM = 13;
/** 작은 맨 위 수관 단은 조금 더 가까이에서만 그린다 (먼 거리 폴리곤 수 절감) */
const TREE_CROWN_TOP_MIN_ZOOM = 14;
/** 가는 줄기는 가까이에서만 보이므로 더 큰 줌에서만 그린다 */
const TREE_TRUNK_MIN_ZOOM = 15;
const BUILDING_MIN_ZOOM = 13;
/** 장면 GeoJSON 타일링 상한 줌 (이후는 오버줌) */
const SCENE_SOURCE_MAX_ZOOM = 16;

/** 건물 기본 색 — 장면 조명이 밝기 계수를 곱했다가 이 값으로 되돌린다 */
export const BUILDING_COLOR = '#b3a99c';
const createTreePartFilter = (part: TreePart): ExpressionSpecification => ['==', ['get', 'part'], part];

/**
 * 수관 색 = 피처의 r/g/b × 밝기 계수(1이면 원래 색).
 * 밤에 광원 색을 낮추면 셰이더가 채널마다 0.3 × (1 − 광원 색) 하한을 둬 회색 판이 되므로, 광원은 흰색으로 두고 색 자체를 어둡게 한다.
 */
export const createTreeCrownColor = (shade: number): ExpressionSpecification =>
  shade === 1
    ? ['rgb', ['get', 'r'], ['get', 'g'], ['get', 'b']]
    : ['rgb', ['*', ['get', 'r'], shade], ['*', ['get', 'g'], shade], ['*', ['get', 'b'], shade]];

const createTreeCrownLayer = (id: MapLayerId, part: TreePart, minzoom: number): FillExtrusionLayerSpecification => ({
  id,
  type: 'fill-extrusion',
  source: MapSourceId.TREES,
  minzoom,
  filter: createTreePartFilter(part),
  layout: { visibility: 'none' },
  paint: {
    'fill-extrusion-color': createTreeCrownColor(1),
    'fill-extrusion-height': ['get', 'height'],
    'fill-extrusion-base': ['get', 'base'],
    'fill-extrusion-opacity': 1,
  },
});

/** 하늘·안개 끔: 배경과 같은 어두운 단색 */
export const SKY_OFF: SkySpecification = {
  'sky-color': '#111418',
  'horizon-color': '#111418',
  'fog-color': '#111418',
  'fog-ground-blend': 1,
  'horizon-fog-blend': 0,
  'sky-horizon-blend': 0,
  'atmosphere-blend': 0,
};

/** 경로 선형 폭 (줌별 px) — 가상 등산 1인칭에서 바꿨다가 복원할 때도 쓴다 */
export const ROUTE_CASING_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 5, 14, 8, 17, 12];
export const ROUTE_GLOW_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 8, 14, 14, 17, 22];
export const ROUTE_LINE_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 11, 2.4, 14, 3.6, 17, 5.5];
export const ROUTE_CASING_OPACITY = 0.85;
export const ROUTE_GLOW_OPACITY = 0.45;

/** 원격 스타일 JSON 없이 코드로 정의한 전체 스타일 */
export const createBaseStyle = (exaggeration: number): StyleSpecification => ({
  version: 8,
  name: 'ridgeline',
  glyphs: GLYPHS_URL,
  sources: {
    [MapSourceId.SATELLITE]: {
      type: 'raster',
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: SATELLITE_ATTRIBUTION,
    },
    [MapSourceId.BASE_MAP]: createBaseMapSource(),
    // MapLibre 권장: 지형과 음영기복은 별도 소스 인스턴스를 쓴다
    [MapSourceId.DEM_TERRAIN]: {
      type: 'raster-dem',
      tiles: [TERRARIUM_TILES],
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
      attribution: DEM_ATTRIBUTION,
    },
    [MapSourceId.DEM_HILLSHADE]: {
      type: 'raster-dem',
      tiles: [TERRARIUM_TILES],
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
    },
    [MapSourceId.TRAILS]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.EAST_WEST_TRAIL]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.POIS]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.PHOTOS]: {
      type: 'geojson',
      data: createEmptyCollection(),
      cluster: true,
      clusterMaxZoom: PHOTO_CLUSTER_MAX_ZOOM,
      clusterRadius: PHOTO_CLUSTER_RADIUS,
    },
    [MapSourceId.FIELD_REPORTS]: createFieldReportSource(),
    [MapSourceId.ROUTE]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.SELECTION]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.ESCAPE_ROUTE]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.STEEP_SECTIONS]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.COMPARE_ROUTE]: { type: 'geojson', data: createEmptyCollection() },
    [MapSourceId.TREES]: { type: 'geojson', data: createEmptyCollection(), maxzoom: SCENE_SOURCE_MAX_ZOOM },
    [MapSourceId.BUILDINGS]: { type: 'geojson', data: createEmptyCollection(), maxzoom: SCENE_SOURCE_MAX_ZOOM },
  },
  terrain: { source: MapSourceId.DEM_TERRAIN, exaggeration },
  sky: SKY_ON,
  light: DEFAULT_LIGHT,
  layers: [
    { id: MapLayerId.BACKGROUND, type: 'background', paint: { 'background-color': '#0c0e11' } },
    // 일반 지도 면·선 (처음에는 숨김 — 배경 지도 선택이 켠다)
    ...createStandardMapLayers(),
    {
      id: MapLayerId.SATELLITE,
      type: 'raster',
      source: MapSourceId.SATELLITE,
      paint: {
        'raster-saturation': SATELLITE_SATURATION,
        'raster-contrast': 0.06,
        'raster-brightness-max': SATELLITE_BRIGHTNESS_MAX,
        'raster-fade-duration': 180,
      },
    },
    {
      id: MapLayerId.HILLSHADE,
      type: 'hillshade',
      source: MapSourceId.DEM_HILLSHADE,
      paint: {
        'hillshade-exaggeration': HILLSHADE_EXAGGERATION,
        'hillshade-illumination-direction': HILLSHADE_ILLUMINATION_DIRECTION,
        'hillshade-illumination-altitude': HILLSHADE_ILLUMINATION_ALTITUDE,
        'hillshade-shadow-color': '#05080c',
        'hillshade-highlight-color': 'rgba(255, 255, 255, 0.06)',
        'hillshade-accent-color': '#05080c',
        'hillshade-illumination-anchor': 'map',
      },
    },
    {
      id: MapLayerId.TRAIL_CASING,
      type: 'line',
      source: MapSourceId.TRAILS,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#0a0c0f',
        'line-opacity': 0.7,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 14, 4, 17, 7],
      },
    },
    {
      id: MapLayerId.TRAIL_LINE,
      type: 'line',
      source: MapSourceId.TRAILS,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-opacity': 0.95,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 14, 1.8, 17, 3.2],
      },
    },
    {
      // 클릭 판정을 넓히기 위한 투명 레이어
      id: MapLayerId.TRAIL_HIT,
      type: 'line',
      source: MapSourceId.TRAILS,
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': HIT_LINE_WIDTH },
    },
    // 동서트레일 (F19): 등산로 선 위, 선택·경로 강조 아래. 선은 등산로보다 굵게
    {
      id: MapLayerId.EAST_WEST_TRAIL_CASING,
      type: 'line',
      source: MapSourceId.EAST_WEST_TRAIL,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#0a0c0f',
        'line-opacity': 0.75,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 3, 11, 4.5, 14, 6.5, 17, 9.5],
      },
    },
    {
      id: MapLayerId.EAST_WEST_TRAIL_LINE,
      type: 'line',
      source: MapSourceId.EAST_WEST_TRAIL,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': EAST_WEST_TRAIL_COLOR,
        'line-opacity': 0.95,
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.5, 11, 2.4, 14, 3.4, 17, 5],
      },
    },
    {
      // 동서트레일 클릭 판정을 넓히기 위한 투명 레이어 (등산로 TRAIL_HIT과 같은 폭)
      id: MapLayerId.EAST_WEST_TRAIL_HIT,
      type: 'line',
      source: MapSourceId.EAST_WEST_TRAIL,
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': HIT_LINE_WIDTH },
    },
    {
      id: MapLayerId.EAST_WEST_TRAIL_LABEL,
      type: 'symbol',
      source: MapSourceId.EAST_WEST_TRAIL,
      minzoom: EAST_WEST_TRAIL_LABEL_MIN_ZOOM,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 400,
        'text-field': ['concat', ['to-string', ['get', 'number']], '구간'],
        'text-font': LABEL_FONT,
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 14, 12],
        'text-letter-spacing': 0.02,
        'text-max-angle': 30,
      },
      paint: {
        'text-color': EAST_WEST_TRAIL_COLOR,
        'text-halo-color': 'rgba(10, 12, 15, 0.92)',
        'text-halo-width': 1.4,
      },
    },
    {
      id: MapLayerId.SELECTION_LINE,
      type: 'line',
      source: MapSourceId.SELECTION,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#F6F7F9',
        'line-opacity': 0.9,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 5, 17, 8],
        'line-gap-width': 0,
      },
    },
    // 비교할 저장 계획의 경로 (F29): 경로 선 아래 얇은 점선
    {
      id: MapLayerId.COMPARE_ROUTE_LINE,
      type: 'line',
      source: MapSourceId.COMPARE_ROUTE,
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': COMPARE_ROUTE_COLOR,
        'line-width': COMPARE_ROUTE_WIDTH,
        'line-dasharray': COMPARE_ROUTE_DASH,
      },
    },
    {
      id: MapLayerId.ROUTE_CASING,
      type: 'line',
      source: MapSourceId.ROUTE,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#0a0c0f',
        'line-opacity': ROUTE_CASING_OPACITY,
        'line-width': ROUTE_CASING_WIDTH,
      },
    },
    {
      id: MapLayerId.ROUTE_GLOW,
      type: 'line',
      source: MapSourceId.ROUTE,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#4C90F0',
        'line-opacity': ROUTE_GLOW_OPACITY,
        'line-blur': 5,
        'line-width': ROUTE_GLOW_WIDTH,
      },
    },
    {
      id: MapLayerId.ROUTE_LINE,
      type: 'line',
      source: MapSourceId.ROUTE,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#8ABBFF',
        'line-width': ROUTE_LINE_WIDTH,
      },
    },
    // 급경사 구간 (F29): 경로 선 위 굵은 선, 고른 구간은 더 굵게
    {
      id: MapLayerId.STEEP_SECTION_LINE,
      type: 'line',
      source: MapSourceId.STEEP_SECTIONS,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': STEEP_SECTION_COLOR,
        'line-width': STEEP_SECTION_WIDTH,
      },
    },
    {
      id: MapLayerId.STEEP_SECTION_SELECTED_LINE,
      type: 'line',
      source: MapSourceId.STEEP_SECTIONS,
      filter: ['==', ['get', 'selected'], true],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': STEEP_SECTION_COLOR,
        'line-width': STEEP_SECTION_SELECTED_WIDTH,
      },
    },
    // 고른 탈출로 (F28): 경로 선·급경사 구간 위 점선
    {
      id: MapLayerId.ESCAPE_ROUTE_LINE,
      type: 'line',
      source: MapSourceId.ESCAPE_ROUTE,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': ESCAPE_ROUTE_COLOR,
        'line-width': ROUTE_LINE_WIDTH,
        'line-dasharray': ESCAPE_ROUTE_DASH,
      },
    },
    {
      // 장면 사실감: 가상 등산 중에만 보인다 (useBuildingLayerSync가 visibility 제어)
      id: MapLayerId.BUILDING_EXTRUSION,
      type: 'fill-extrusion',
      source: MapSourceId.BUILDINGS,
      minzoom: BUILDING_MIN_ZOOM,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': BUILDING_COLOR,
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 1,
      },
    },
    {
      id: MapLayerId.TREE_TRUNK,
      type: 'fill-extrusion',
      source: MapSourceId.TREES,
      minzoom: TREE_TRUNK_MIN_ZOOM,
      filter: createTreePartFilter(TreePart.TRUNK),
      layout: { visibility: 'none' },
      paint: {
        // 줄기는 모두 같은 색이라 상수로 둔다 (장면 조명 밝기 변경 시 재배치 없이 바뀜)
        'fill-extrusion-color': TRUNK_COLOR,
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-opacity': 1,
      },
    },
    createTreeCrownLayer(MapLayerId.TREE_CROWN, TreePart.CROWN, TREE_CROWN_MIN_ZOOM),
    createTreeCrownLayer(MapLayerId.TREE_CROWN_TOP, TreePart.CROWN_TOP, TREE_CROWN_TOP_MIN_ZOOM),
    {
      id: MapLayerId.SELECTION_POINT,
      type: 'circle',
      source: MapSourceId.SELECTION,
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', IS_TRAIL_ENDPOINT]],
      paint: {
        'circle-radius': 13,
        'circle-color': 'rgba(246, 247, 249, 0.08)',
        'circle-stroke-color': '#F6F7F9',
        'circle-stroke-width': 1.5,
        'circle-pitch-alignment': 'viewport',
      },
    },
    // 지명·도로명: 두 배경 모두에 겹치고, 앱이 그리는 POI·사진 심볼보다 아래
    ...createPlaceLabelLayers(LABEL_FONT),
    // 고른 등산로 끝점 원 (F26): 지명 위, POI 심볼 아래 — 글자 레이어는 POI 심볼 바로 위
    {
      id: MapLayerId.SELECTION_ENDPOINT,
      type: 'circle',
      source: MapSourceId.SELECTION,
      filter: IS_TRAIL_ENDPOINT,
      paint: {
        'circle-radius': 5,
        'circle-color': ['match', ['get', 'endpoint'], TrailEndpoint.START, TRAIL_START_COLOR, TRAIL_END_COLOR],
        'circle-stroke-color': '#F6F7F9',
        'circle-stroke-width': 1.5,
        'circle-pitch-alignment': 'viewport',
      },
    },
    {
      id: MapLayerId.POI_SYMBOL,
      type: 'symbol',
      source: MapSourceId.POIS,
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': 1,
        'icon-allow-overlap': true,
        'icon-padding': 0,
        'symbol-sort-key': ['get', 'rank'],
        'text-field': ['get', 'label'],
        'text-font': LABEL_FONT,
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 15, 12],
        'text-offset': [0, 1.05],
        'text-anchor': 'top',
        'text-optional': true,
        'text-max-width': 9,
        'text-letter-spacing': 0.02,
      },
      paint: {
        'text-color': '#F6F7F9',
        'text-halo-color': 'rgba(10, 12, 15, 0.92)',
        'text-halo-width': 1.4,
      },
    },
    // 끝점 글자는 POI 심볼 위 — 봉우리 아이콘이 "시작"·"끝"을 가리지 않게 (F26)
    {
      id: MapLayerId.SELECTION_ENDPOINT_LABEL,
      type: 'symbol',
      source: MapSourceId.SELECTION,
      filter: IS_TRAIL_ENDPOINT,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': LABEL_FONT,
        'text-size': 11,
        'text-anchor': 'bottom',
        'text-offset': [0, -0.7],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-letter-spacing': 0.02,
      },
      paint: {
        'text-color': '#F6F7F9',
        'text-halo-color': 'rgba(10, 12, 15, 0.92)',
        'text-halo-width': 1.4,
      },
    },
    // 탈출로 하산 지점 원·이름 (F28): POI 심볼·끝점 글자 위 — 봉우리 아이콘이 가리지 않게
    {
      id: MapLayerId.ESCAPE_ROUTE_EXIT,
      type: 'circle',
      source: MapSourceId.ESCAPE_ROUTE,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 6,
        'circle-color': ESCAPE_EXIT_COLOR,
        'circle-stroke-color': '#F6F7F9',
        'circle-stroke-width': 1.5,
        'circle-pitch-alignment': 'viewport',
      },
    },
    {
      id: MapLayerId.ESCAPE_ROUTE_EXIT_LABEL,
      type: 'symbol',
      source: MapSourceId.ESCAPE_ROUTE,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': LABEL_FONT,
        'text-size': 11,
        'text-anchor': 'bottom',
        'text-offset': [0, -0.8],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-letter-spacing': 0.02,
      },
      paint: {
        'text-color': ESCAPE_ROUTE_COLOR,
        'text-halo-color': 'rgba(10, 12, 15, 0.92)',
        'text-halo-width': 1.4,
      },
    },
    {
      // 사진 클러스터: 패널색 원 + 사진색 헤어라인, 개수에 따라 크기 단계
      id: MapLayerId.PHOTO_CLUSTER,
      type: 'circle',
      source: MapSourceId.PHOTOS,
      filter: IS_CLUSTER,
      paint: {
        'circle-radius': ['step', ['get', 'point_count'], 10, 10, 12, 50, 15],
        'circle-color': 'rgba(17, 20, 24, 0.92)',
        'circle-stroke-color': PHOTO_COLOR,
        'circle-stroke-width': 1.2,
        'circle-pitch-alignment': 'viewport',
      },
    },
    {
      id: MapLayerId.PHOTO_CLUSTER_COUNT,
      type: 'symbol',
      source: MapSourceId.PHOTOS,
      filter: IS_CLUSTER,
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': LABEL_FONT,
        'text-size': 10,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#F6F7F9' },
    },
    {
      id: MapLayerId.PHOTO_SYMBOL,
      type: 'symbol',
      source: MapSourceId.PHOTOS,
      filter: ['!', IS_CLUSTER],
      layout: {
        'icon-image': PHOTO_IMAGE_ID,
        'icon-size': 1,
        'icon-allow-overlap': true,
        'icon-padding': 0,
      },
    },
    // 현장 제보 (F22): 맨 위 — 위험 안내가 사진·시설에 가리지 않게
    ...createFieldReportLayers(LABEL_FONT),
  ],
});
