import type { FeatureCollection, Point } from 'geojson';
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  GeoJSONSourceSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';
import type { FieldReport } from '@shared/report/FieldReport';
import { FIELD_REPORT_KIND_META } from '@shared/report/FieldReportKindMeta';
import { createEmptyCollection } from './FeatureBuilders';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';

/** 이 줌을 넘으면 개별 마커로 풀린다 */
const FIELD_REPORT_CLUSTER_MAX_ZOOM = 15;
/** 클러스터 병합 반경 (px) */
const FIELD_REPORT_CLUSTER_RADIUS = 36;
const CLUSTER_STROKE_COLOR = '#EC9A3C';
/** 내 제보 테두리 (흰색) / 남의 제보 테두리 (어두운 색) */
const MINE_STROKE_COLOR = '#F6F7F9';
const OTHER_STROKE_COLOR = '#111418';
const IS_CLUSTER: ExpressionSpecification = ['has', 'point_count'];

/** 클릭·커서 판정 대상 (개별 마커·클러스터) */
export const FIELD_REPORT_INTERACTIVE_LAYERS: readonly MapLayerId[] = [
  MapLayerId.FIELD_REPORT_CIRCLE,
  MapLayerId.FIELD_REPORT_CLUSTER,
];

/** 레이어 토글 하나로 함께 켜고 끄는 레이어 */
export const FIELD_REPORT_LAYER_IDS: readonly MapLayerId[] = [
  MapLayerId.FIELD_REPORT_CLUSTER,
  MapLayerId.FIELD_REPORT_CLUSTER_COUNT,
  MapLayerId.FIELD_REPORT_CIRCLE,
  MapLayerId.FIELD_REPORT_GLYPH,
];

/** 현장 제보 GeoJSON 소스 (같은 지점 근처는 클러스터) */
export const createFieldReportSource = (): GeoJSONSourceSpecification => ({
  type: 'geojson',
  data: createEmptyCollection(),
  cluster: true,
  clusterMaxZoom: FIELD_REPORT_CLUSTER_MAX_ZOOM,
  clusterRadius: FIELD_REPORT_CLUSTER_RADIUS,
});

/** 제보 → 점 피처 (색·글자는 종류에서, 최신 제보가 위에 그려지도록 정렬 키) */
export const buildFieldReportCollection = (reports: readonly FieldReport[]): FeatureCollection<Point> => ({
  type: 'FeatureCollection',
  features: reports.map((report) => {
    const meta = FIELD_REPORT_KIND_META[report.kind];

    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [report.point.lng, report.point.lat] },
      properties: {
        id: report.id,
        kind: report.kind,
        color: meta.color,
        glyph: meta.glyph,
        isMine: report.isMine,
        sortKey: report.createdAtMs,
      },
    };
  }),
});

/**
 * 현장 제보 레이어 (데스크탑·웹·모바일 공용 스타일). 원·글자는 지면 기준(pitch-alignment map)으로 3D 지형 위에 붙여 그린다.
 * 클러스터: 패널색 원 + 주황 테두리 + 개수. 개별: 종류 색 원 + 종류 글자, 내 제보는 흰 테두리.
 */
export const createFieldReportLayers = (font: string[]): Array<CircleLayerSpecification | SymbolLayerSpecification> => [
  {
    id: MapLayerId.FIELD_REPORT_CLUSTER,
    type: 'circle',
    source: MapSourceId.FIELD_REPORTS,
    filter: IS_CLUSTER,
    paint: {
      'circle-radius': ['step', ['get', 'point_count'], 11, 10, 13, 50, 16],
      'circle-color': 'rgba(17, 20, 24, 0.92)',
      'circle-stroke-color': CLUSTER_STROKE_COLOR,
      'circle-stroke-width': 1.6,
      'circle-pitch-alignment': 'map',
    },
  },
  {
    id: MapLayerId.FIELD_REPORT_CLUSTER_COUNT,
    type: 'symbol',
    source: MapSourceId.FIELD_REPORTS,
    filter: IS_CLUSTER,
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': font,
      'text-size': 11,
      'text-allow-overlap': true,
      'text-ignore-placement': true,
      'text-pitch-alignment': 'map',
    },
    paint: { 'text-color': '#F6F7F9' },
  },
  {
    id: MapLayerId.FIELD_REPORT_CIRCLE,
    type: 'circle',
    source: MapSourceId.FIELD_REPORTS,
    filter: ['!', IS_CLUSTER],
    layout: { 'circle-sort-key': ['get', 'sortKey'] },
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 8, 14, 11, 17, 13],
      'circle-color': ['get', 'color'],
      'circle-stroke-color': ['case', ['get', 'isMine'], MINE_STROKE_COLOR, OTHER_STROKE_COLOR],
      'circle-stroke-width': ['case', ['get', 'isMine'], 2, 1.2],
      'circle-pitch-alignment': 'map',
    },
  },
  {
    id: MapLayerId.FIELD_REPORT_GLYPH,
    type: 'symbol',
    source: MapSourceId.FIELD_REPORTS,
    filter: ['!', IS_CLUSTER],
    layout: {
      'text-field': ['get', 'glyph'],
      'text-font': font,
      'text-size': ['interpolate', ['linear'], ['zoom'], 9, 9, 14, 11, 17, 12],
      'text-allow-overlap': true,
      'text-ignore-placement': true,
      'text-pitch-alignment': 'map',
      'symbol-sort-key': ['get', 'sortKey'],
    },
    paint: { 'text-color': '#111418' },
  },
];
