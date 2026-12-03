import type {
  BackgroundLayerSpecification,
  ExpressionSpecification,
  FillLayerSpecification,
  LayerSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
  VectorSourceSpecification,
} from 'maplibre-gl';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';

/**
 * 일반 지도·지명 벡터 타일 (OpenFreeMap 공개 인스턴스, OpenMapTiles 스키마).
 * 원격 스타일 JSON·스프라이트 없이 TileJSON만 받고 레이어는 아래에서 코드로 칠한다.
 */
export const BASE_MAP_TILES_URL = 'https://tiles.openfreemap.org/planet';
/** 출처 표기 (필수 부분은 "© OpenMapTiles", OpenStreetMap 표기는 상태바에 이미 있다) */
export const BASE_MAP_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles';

/** 지도 글자: 한글 이름이 있으면 그것을, 없으면 현지 이름 */
const NAME_FIELD: ExpressionSpecification = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
/** 위성영상·일반 지도 어느 쪽에서도 읽히는 어두운 글자 테두리 */
const LABEL_HALO_COLOR = 'rgba(10, 12, 15, 0.9)';
const LABEL_HALO_WIDTH = 1.4;
const LABEL_HALO_BLUR = 0.4;

/** 다크 팔레트 일반 지도 색 (앱 배경 #111418보다 한 단계 밝은 땅 위에 수면·도로가 구분되게) */
const LAND_COLOR = '#1d2228';
const WOOD_COLOR = '#1c2a24';
const GRASS_COLOR = '#1e2826';
const PARK_COLOR = '#203026';
const RESIDENTIAL_COLOR = '#232830';
const WATER_COLOR = '#173a57';
const WATERWAY_COLOR = '#2a5d86';
const BUILDING_COLOR = '#2d333c';
const BUILDING_OUTLINE_COLOR = '#363d47';
const ROAD_CASING_COLOR = '#0f1216';
const ROAD_MAJOR_COLOR = '#b9a071';
const ROAD_SECONDARY_COLOR = '#9aa3b0';
const ROAD_MINOR_COLOR = '#6b7684';
const ROAD_PATH_COLOR = '#7f8a99';
const RAIL_COLOR = '#7a8492';
const BOUNDARY_COLOR = '#8f99a8';
const BOUNDARY_COUNTRY_COLOR = '#c5ccd6';

/** 지명 글자색 */
const PLACE_MAJOR_TEXT_COLOR = '#abb3bf';
const PLACE_TEXT_COLOR = '#f6f7f9';
const PLACE_MINOR_TEXT_COLOR = '#d6dbe2';
const ROAD_TEXT_COLOR = '#d6dbe2';
const WATER_TEXT_COLOR = '#8fc0ea';
const PEAK_TEXT_COLOR = '#e8dcc0';

/** 건물은 가까이에서만 그린다 */
const BUILDING_MIN_ZOOM = 14;
const ROAD_MINOR_MIN_ZOOM = 12;
const ROAD_MINOR_CASING_MIN_ZOOM = 13;
const ROAD_PATH_MIN_ZOOM = 13;
const ROAD_LABEL_MIN_ZOOM = 12;
const PEAK_LABEL_MIN_ZOOM = 11;
/** rank가 없는 지명은 뒤로 미룬다 (symbol-sort-key가 작을수록 먼저 배치) */
const PLACE_RANK_FALLBACK = 99;

const IS_LINE: ExpressionSpecification = [
  'in',
  ['geometry-type'],
  ['literal', ['LineString', 'MultiLineString']],
];
const IS_POLYGON: ExpressionSpecification = [
  'in',
  ['geometry-type'],
  ['literal', ['Polygon', 'MultiPolygon']],
];
const IS_POINT: ExpressionSpecification = ['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]];
/** 터널 구간은 지표에 그리지 않는다 */
const IS_NOT_TUNNEL: ExpressionSpecification = ['!=', ['get', 'brunnel'], 'tunnel'];
const HIDDEN = { visibility: 'none' } as const;

const createClassFilter = (classes: string[]): ExpressionSpecification => [
  'in',
  ['get', 'class'],
  ['literal', classes],
];

const createRoadFilter = (classes: string[]): ExpressionSpecification => [
  'all',
  IS_LINE,
  IS_NOT_TUNNEL,
  createClassFilter(classes),
];

/** 줌별 선 굵기 (px) — 도로처럼 가까울수록 빠르게 굵어진다 */
const createLineWidth = (stops: Array<[number, number]>): ExpressionSpecification => [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  ...stops.flat(),
];

const MAJOR_ROAD_CLASSES = ['motorway', 'trunk', 'primary'];
const SECONDARY_ROAD_CLASSES = ['secondary', 'tertiary'];
const MINOR_ROAD_CLASSES = ['minor', 'service'];
const PATH_CLASSES = ['path', 'track', 'pedestrian'];
const MINOR_PLACE_CLASSES = [
  'village',
  'suburb',
  'quarter',
  'neighbourhood',
  'borough',
  'hamlet',
  'isolated_dwelling',
  'island',
];
const MAJOR_PLACE_CLASSES = ['country', 'state', 'province'];
const PEAK_CLASSES = ['peak', 'volcano'];

const MAJOR_ROAD_WIDTH = createLineWidth([
  [5, 0.6],
  [10, 1.4],
  [14, 4],
  [18, 14],
]);
const MAJOR_ROAD_CASING_WIDTH = createLineWidth([
  [5, 1.2],
  [10, 2.8],
  [14, 6.5],
  [18, 18],
]);
const SECONDARY_ROAD_WIDTH = createLineWidth([
  [8, 0.4],
  [12, 1.2],
  [14, 2.6],
  [18, 10],
]);
const SECONDARY_ROAD_CASING_WIDTH = createLineWidth([
  [8, 1],
  [12, 2.6],
  [14, 4.4],
  [18, 13],
]);
const MINOR_ROAD_WIDTH = createLineWidth([
  [12, 0.5],
  [14, 1.6],
  [18, 7],
]);
const MINOR_ROAD_CASING_WIDTH = createLineWidth([
  [13, 1.4],
  [14, 3],
  [18, 9.5],
]);

interface FillLayerOptions {
  /** 면 도형 조건에 더할 필터 */
  filter?: ExpressionSpecification;
  opacity?: number;
}

const createFillLayer = (
  id: MapLayerId,
  sourceLayer: string,
  color: string,
  { filter, opacity = 1 }: FillLayerOptions = {},
): FillLayerSpecification => ({
  id,
  type: 'fill',
  source: MapSourceId.BASE_MAP,
  'source-layer': sourceLayer,
  filter: filter ? ['all', IS_POLYGON, filter] : IS_POLYGON,
  layout: HIDDEN,
  paint: { 'fill-color': color, 'fill-opacity': opacity },
});

const createRoadLayer = (
  id: MapLayerId,
  classes: string[],
  color: string,
  width: ExpressionSpecification,
  minzoom = 0,
): LineLayerSpecification => ({
  id,
  type: 'line',
  source: MapSourceId.BASE_MAP,
  'source-layer': 'transportation',
  minzoom,
  filter: createRoadFilter(classes),
  layout: { ...HIDDEN, 'line-join': 'round', 'line-cap': 'round' },
  paint: { 'line-color': color, 'line-width': width },
});

const createBoundaryLayer = (
  id: MapLayerId,
  levelFilter: ExpressionSpecification,
  paint: LineLayerSpecification['paint'],
  minzoom = 0,
): LineLayerSpecification => ({
  id,
  type: 'line',
  source: MapSourceId.BASE_MAP,
  'source-layer': 'boundary',
  minzoom,
  // 해상 경계는 바다 위에 선만 남겨 지도를 어지럽히므로 그리지 않는다
  filter: ['all', IS_LINE, ['!=', ['get', 'maritime'], 1], levelFilter],
  layout: { ...HIDDEN, 'line-join': 'round' },
  paint,
});

export const createBaseMapSource = (): VectorSourceSpecification => ({
  type: 'vector',
  url: BASE_MAP_TILES_URL,
  attribution: BASE_MAP_ATTRIBUTION,
});

/**
 * 일반 지도 면·선 레이어 (아래→위). 모두 숨김으로 시작해 위성 배경에서는 면·선 타일을 그리지 않는다.
 * 음영기복이 이 위에 겹쳐 지형이 드러난다.
 */
export const createStandardMapLayers = (): LayerSpecification[] => {
  const land: BackgroundLayerSpecification = {
    id: MapLayerId.STANDARD_LAND,
    type: 'background',
    layout: HIDDEN,
    paint: { 'background-color': LAND_COLOR },
  };

  return [
    land,
    createFillLayer(MapLayerId.STANDARD_RESIDENTIAL, 'landuse', RESIDENTIAL_COLOR, {
      filter: createClassFilter(['residential', 'suburb', 'neighbourhood']),
    }),
    createFillLayer(MapLayerId.STANDARD_GRASS, 'landcover', GRASS_COLOR, {
      filter: createClassFilter(['grass', 'farmland']),
    }),
    createFillLayer(MapLayerId.STANDARD_WOOD, 'landcover', WOOD_COLOR, {
      filter: createClassFilter(['wood']),
    }),
    // 국립공원 등 넓은 구역이라 숲 위에 옅게만 얹는다
    createFillLayer(MapLayerId.STANDARD_PARK, 'park', PARK_COLOR, { opacity: 0.55 }),
    createFillLayer(MapLayerId.STANDARD_WATER, 'water', WATER_COLOR),
    {
      id: MapLayerId.STANDARD_WATERWAY,
      type: 'line',
      source: MapSourceId.BASE_MAP,
      'source-layer': 'waterway',
      minzoom: 8,
      filter: ['all', IS_LINE, IS_NOT_TUNNEL],
      layout: { ...HIDDEN, 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': WATERWAY_COLOR,
        'line-width': [
          'interpolate',
          ['exponential', 1.3],
          ['zoom'],
          8,
          ['match', ['get', 'class'], 'river', 0.8, 0.3],
          13,
          ['match', ['get', 'class'], 'river', 2, 0.8],
          18,
          ['match', ['get', 'class'], 'river', 6, 2.5],
        ],
      },
    },
    {
      id: MapLayerId.STANDARD_BUILDING,
      type: 'fill',
      source: MapSourceId.BASE_MAP,
      'source-layer': 'building',
      minzoom: BUILDING_MIN_ZOOM,
      filter: IS_POLYGON,
      layout: HIDDEN,
      paint: {
        'fill-color': BUILDING_COLOR,
        'fill-outline-color': BUILDING_OUTLINE_COLOR,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], BUILDING_MIN_ZOOM, 0.6, 16, 1],
      },
    },
    {
      id: MapLayerId.STANDARD_ROAD_PATH,
      type: 'line',
      source: MapSourceId.BASE_MAP,
      'source-layer': 'transportation',
      minzoom: ROAD_PATH_MIN_ZOOM,
      filter: createRoadFilter(PATH_CLASSES),
      layout: { ...HIDDEN, 'line-join': 'round' },
      paint: {
        'line-color': ROAD_PATH_COLOR,
        'line-width': createLineWidth([
          [13, 0.6],
          [18, 2],
        ]),
        'line-dasharray': [2, 1.5],
      },
    },
    createRoadLayer(
      MapLayerId.STANDARD_ROAD_MINOR_CASING,
      MINOR_ROAD_CLASSES,
      ROAD_CASING_COLOR,
      MINOR_ROAD_CASING_WIDTH,
      ROAD_MINOR_CASING_MIN_ZOOM,
    ),
    createRoadLayer(
      MapLayerId.STANDARD_ROAD_SECONDARY_CASING,
      SECONDARY_ROAD_CLASSES,
      ROAD_CASING_COLOR,
      SECONDARY_ROAD_CASING_WIDTH,
      10,
    ),
    createRoadLayer(
      MapLayerId.STANDARD_ROAD_MAJOR_CASING,
      MAJOR_ROAD_CLASSES,
      ROAD_CASING_COLOR,
      MAJOR_ROAD_CASING_WIDTH,
      8,
    ),
    createRoadLayer(
      MapLayerId.STANDARD_ROAD_MINOR,
      MINOR_ROAD_CLASSES,
      ROAD_MINOR_COLOR,
      MINOR_ROAD_WIDTH,
      ROAD_MINOR_MIN_ZOOM,
    ),
    createRoadLayer(
      MapLayerId.STANDARD_ROAD_SECONDARY,
      SECONDARY_ROAD_CLASSES,
      ROAD_SECONDARY_COLOR,
      SECONDARY_ROAD_WIDTH,
      8,
    ),
    createRoadLayer(
      MapLayerId.STANDARD_ROAD_MAJOR,
      MAJOR_ROAD_CLASSES,
      ROAD_MAJOR_COLOR,
      MAJOR_ROAD_WIDTH,
      5,
    ),
    {
      id: MapLayerId.STANDARD_RAIL,
      type: 'line',
      source: MapSourceId.BASE_MAP,
      'source-layer': 'transportation',
      minzoom: 10,
      filter: createRoadFilter(['rail']),
      layout: HIDDEN,
      paint: {
        'line-color': RAIL_COLOR,
        'line-width': createLineWidth([
          [10, 0.6],
          [14, 1.4],
          [18, 3],
        ]),
        'line-dasharray': [3, 2],
      },
    },
    createBoundaryLayer(
      MapLayerId.STANDARD_BOUNDARY_LOCAL,
      ['all', ['>=', ['get', 'admin_level'], 5], ['<=', ['get', 'admin_level'], 8]],
      {
        'line-color': BOUNDARY_COLOR,
        'line-opacity': 0.6,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 1],
        'line-dasharray': [2, 2],
      },
      9,
    ),
    createBoundaryLayer(MapLayerId.STANDARD_BOUNDARY_STATE, ['==', ['get', 'admin_level'], 4], {
      'line-color': BOUNDARY_COLOR,
      'line-opacity': 0.8,
      'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 10, 1.4, 14, 2],
      'line-dasharray': [4, 2],
    }),
    createBoundaryLayer(MapLayerId.STANDARD_BOUNDARY_COUNTRY, ['==', ['get', 'admin_level'], 2], {
      'line-color': BOUNDARY_COUNTRY_COLOR,
      'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 10, 2, 14, 3],
    }),
  ];
};

/** 글자 레이어 공통 페인트 (밝은 글자 + 어두운 테두리) */
const createLabelPaint = (color: string): SymbolLayerSpecification['paint'] => ({
  'text-color': color,
  'text-halo-color': LABEL_HALO_COLOR,
  'text-halo-width': LABEL_HALO_WIDTH,
  'text-halo-blur': LABEL_HALO_BLUR,
});

const PLACE_SORT_KEY: ExpressionSpecification = [
  'case',
  ['has', 'rank'],
  ['to-number', ['get', 'rank']],
  PLACE_RANK_FALLBACK,
];

const createPlaceLayer = (
  id: MapLayerId,
  font: string[],
  classes: string[],
  textSize: ExpressionSpecification,
  color: string,
  zoomRange: { minzoom: number; maxzoom?: number },
): SymbolLayerSpecification => ({
  id,
  type: 'symbol',
  source: MapSourceId.BASE_MAP,
  'source-layer': 'place',
  ...zoomRange,
  filter: createClassFilter(classes),
  layout: {
    'text-field': NAME_FIELD,
    'text-font': font,
    'text-size': textSize,
    'text-max-width': 8,
    'text-padding': 4,
    'symbol-sort-key': PLACE_SORT_KEY,
  },
  paint: createLabelPaint(color),
});

/**
 * 지명·도로명·수계·봉우리 글자 레이어 (아래→위, 위의 레이어가 먼저 자리를 잡는다).
 * 아이콘(스프라이트) 없이 글자만 쓰고, 표시 여부는 지명 토글이 정한다(처음에는 보임).
 */
export const createPlaceLabelLayers = (font: string[]): SymbolLayerSpecification[] => [
  {
    id: MapLayerId.LABEL_WATERWAY,
    type: 'symbol',
    source: MapSourceId.BASE_MAP,
    'source-layer': 'waterway',
    minzoom: 12,
    filter: ['all', IS_LINE, createClassFilter(['river', 'stream'])],
    layout: {
      'text-field': NAME_FIELD,
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 12],
      'symbol-placement': 'line',
      'symbol-spacing': 400,
      'text-max-angle': 30,
      'text-padding': 4,
    },
    paint: createLabelPaint(WATER_TEXT_COLOR),
  },
  {
    id: MapLayerId.LABEL_WATER_LINE,
    type: 'symbol',
    source: MapSourceId.BASE_MAP,
    'source-layer': 'water_name',
    filter: IS_LINE,
    layout: {
      'text-field': NAME_FIELD,
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 13],
      'symbol-placement': 'line',
      'symbol-spacing': 400,
      'text-max-angle': 30,
      'text-padding': 4,
    },
    paint: createLabelPaint(WATER_TEXT_COLOR),
  },
  {
    id: MapLayerId.LABEL_WATER,
    type: 'symbol',
    source: MapSourceId.BASE_MAP,
    'source-layer': 'water_name',
    filter: IS_POINT,
    layout: {
      'text-field': NAME_FIELD,
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 10, 12, 14, 13],
      'text-max-width': 8,
      'text-padding': 4,
      'text-letter-spacing': 0.04,
    },
    paint: createLabelPaint(WATER_TEXT_COLOR),
  },
  {
    id: MapLayerId.LABEL_ROAD,
    type: 'symbol',
    source: MapSourceId.BASE_MAP,
    'source-layer': 'transportation_name',
    minzoom: ROAD_LABEL_MIN_ZOOM,
    filter: IS_LINE,
    layout: {
      'text-field': NAME_FIELD,
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], ROAD_LABEL_MIN_ZOOM, 10, 16, 12],
      'symbol-placement': 'line',
      'symbol-spacing': 350,
      'text-max-angle': 30,
      'text-padding': 4,
    },
    paint: createLabelPaint(ROAD_TEXT_COLOR),
  },
  {
    id: MapLayerId.LABEL_PEAK,
    type: 'symbol',
    source: MapSourceId.BASE_MAP,
    'source-layer': 'mountain_peak',
    minzoom: PEAK_LABEL_MIN_ZOOM,
    filter: ['all', IS_POINT, createClassFilter(PEAK_CLASSES)],
    layout: {
      // 이름 + 줄바꿈 + 고도(m, 있을 때만)
      'text-field': [
        'format',
        NAME_FIELD,
        {},
        ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['get', 'ele']], ' m'], ''],
        { 'font-scale': 0.85 },
      ],
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], PEAK_LABEL_MIN_ZOOM, 10, 15, 12],
      'text-max-width': 8,
      'text-padding': 4,
      'symbol-sort-key': PLACE_SORT_KEY,
    },
    paint: createLabelPaint(PEAK_TEXT_COLOR),
  },
  createPlaceLayer(
    MapLayerId.LABEL_PLACE_MINOR,
    font,
    MINOR_PLACE_CLASSES,
    ['interpolate', ['linear'], ['zoom'], 11, 10, 15, 12],
    PLACE_MINOR_TEXT_COLOR,
    { minzoom: 11 },
  ),
  createPlaceLayer(
    MapLayerId.LABEL_PLACE_TOWN,
    font,
    ['town'],
    ['interpolate', ['linear'], ['zoom'], 8, 11, 14, 14],
    PLACE_TEXT_COLOR,
    { minzoom: 8 },
  ),
  createPlaceLayer(
    MapLayerId.LABEL_PLACE_CITY,
    font,
    ['city'],
    ['interpolate', ['linear'], ['zoom'], 5, 13, 12, 16],
    PLACE_TEXT_COLOR,
    { minzoom: 5 },
  ),
  createPlaceLayer(
    MapLayerId.LABEL_PLACE_MAJOR,
    font,
    MAJOR_PLACE_CLASSES,
    ['interpolate', ['linear'], ['zoom'], 3, 11, 8, 14],
    PLACE_MAJOR_TEXT_COLOR,
    { minzoom: 3, maxzoom: 10 },
  ),
];

/** 비어 있지 않은 레이어 id 목록 (첫 레이어를 기준점으로 쓸 수 있게) */
type NonEmptyLayerIds = [MapLayerId, ...MapLayerId[]];

/** createStandardMapLayers가 돌려주는 레이어 id (순서 동일) */
export const STANDARD_MAP_LAYER_IDS: NonEmptyLayerIds = [
  MapLayerId.STANDARD_LAND,
  MapLayerId.STANDARD_RESIDENTIAL,
  MapLayerId.STANDARD_GRASS,
  MapLayerId.STANDARD_WOOD,
  MapLayerId.STANDARD_PARK,
  MapLayerId.STANDARD_WATER,
  MapLayerId.STANDARD_WATERWAY,
  MapLayerId.STANDARD_BUILDING,
  MapLayerId.STANDARD_ROAD_PATH,
  MapLayerId.STANDARD_ROAD_MINOR_CASING,
  MapLayerId.STANDARD_ROAD_SECONDARY_CASING,
  MapLayerId.STANDARD_ROAD_MAJOR_CASING,
  MapLayerId.STANDARD_ROAD_MINOR,
  MapLayerId.STANDARD_ROAD_SECONDARY,
  MapLayerId.STANDARD_ROAD_MAJOR,
  MapLayerId.STANDARD_RAIL,
  MapLayerId.STANDARD_BOUNDARY_LOCAL,
  MapLayerId.STANDARD_BOUNDARY_STATE,
  MapLayerId.STANDARD_BOUNDARY_COUNTRY,
];

/** createPlaceLabelLayers가 돌려주는 레이어 id (순서 동일) */
export const PLACE_LABEL_LAYER_IDS: NonEmptyLayerIds = [
  MapLayerId.LABEL_WATERWAY,
  MapLayerId.LABEL_WATER_LINE,
  MapLayerId.LABEL_WATER,
  MapLayerId.LABEL_ROAD,
  MapLayerId.LABEL_PEAK,
  MapLayerId.LABEL_PLACE_MINOR,
  MapLayerId.LABEL_PLACE_TOWN,
  MapLayerId.LABEL_PLACE_CITY,
  MapLayerId.LABEL_PLACE_MAJOR,
];
