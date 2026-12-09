import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type { EastWestTrailSection } from '@shared/domain/eastwesttrail/EastWestTrail';
import type { EscapeRoute } from '@shared/model/EscapeRoute';
import type { Building } from '@shared/model/Building';
import { MIN_CLOSED_RING_POINTS } from '@shared/model/GeometryLimits';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { Photo } from '@shared/model/Photo';
import type { Poi } from '@shared/model/Poi';
import { PoiKind } from '@shared/model/PoiKind';
import type { SteepSection } from '@shared/model/SlopeAnalysis';
import type { Trail } from '@shared/model/Trail';
import { SAC_SCALE_META, TRAIL_KIND_META } from '@renderer/data/ObjectCatalog';
import { listVisiblePois } from '@renderer/util/PoiVisibility';
import { toPoiImageId } from './PoiImages';
import { TrailEndpoint } from './TrailEndpoint';

const LABELLED_KINDS = new Set<PoiKind>([PoiKind.PEAK, PoiKind.HUT]);

export const createEmptyCollection = (): FeatureCollection => ({ type: 'FeatureCollection', features: [] });

const toPosition = (point: GeoPoint): [number, number] => [point.lng, point.lat];

const getTrailColor = (trail: Trail): string =>
  trail.sacScale ? SAC_SCALE_META[trail.sacScale].color : TRAIL_KIND_META[trail.kind].color;

export const buildTrailCollection = (trails: Trail[]): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: trails.map((trail) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: trail.points.map(toPosition) },
    properties: {
      id: trail.id,
      name: trail.name ?? '',
      kind: trail.kind,
      sac: trail.sacScale ?? '',
      color: getTrailColor(trail),
    },
  })),
});

/** 동서트레일 구간 선 (구간마다 LineString, 속성 number — 글자 레이어가 `N구간`으로 그린다) */
export const buildEastWestTrailCollection = (sections: EastWestTrailSection[]): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: sections.map((section) => ({
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: section.path.map(([lng, lat]): [number, number] => [lng, lat]),
    },
    properties: { number: section.number },
  })),
});

const buildPoiLabel = (poi: Poi): string => {
  if (!poi.name || !LABELLED_KINDS.has(poi.kind)) {
    return '';
  }

  if (poi.kind === PoiKind.PEAK && poi.elevation !== undefined) {
    return `${poi.name} ${Math.round(poi.elevation)}`;
  }

  return poi.name;
};

/** POI 마커. 숨기는 종류(주차장)는 그리지 않는다 */
export const buildPoiCollection = (pois: Poi[]): FeatureCollection<Point> => ({
  type: 'FeatureCollection',
  features: listVisiblePois(pois).map((poi) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: toPosition(poi.point) },
    properties: {
      id: poi.id,
      kind: poi.kind,
      icon: toPoiImageId(poi.kind),
      label: buildPoiLabel(poi),
      // 높은 봉우리 → 이름 있는 POI → 나머지 순으로 배치한다
      rank: poi.kind === PoiKind.PEAK ? -(poi.elevation ?? 0) : poi.name ? 1000 : 2000,
    },
  })),
});

/** 현장 사진 점 (클러스터 소스용, 속성은 id만 둔다) */
export const buildPhotoCollection = (photos: Photo[]): FeatureCollection<Point> => ({
  type: 'FeatureCollection',
  features: photos.map((photo) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: toPosition(photo.point) },
    properties: { id: photo.id },
  })),
});

/** OSM 건물 외곽선 → 입체(fill-extrusion)용 폴리곤 (높이는 properties.height, m) */
export const buildBuildingCollection = (buildings: Building[]): FeatureCollection<Polygon> => ({
  type: 'FeatureCollection',
  features: buildings
    .filter((building) => building.ring.length >= MIN_CLOSED_RING_POINTS)
    .map((building) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [building.ring.map(toPosition)] },
      properties: { id: building.id, name: building.name ?? '', height: building.height },
    })),
});

export const buildLineCollection = (points: GeoPoint[]): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features:
    points.length >= 2
      ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: points.map(toPosition) }, properties: {} }]
      : [],
});

export const buildPointFeature = (point: GeoPoint): Feature<Point> => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: toPosition(point) },
  properties: {},
});

/** 끝점 표시 글자 */
const TRAIL_ENDPOINT_LABELS: Record<TrailEndpoint, string> = {
  [TrailEndpoint.START]: '시작',
  [TrailEndpoint.END]: '끝',
};

const buildTrailEndpointFeature = (point: GeoPoint, endpoint: TrailEndpoint): Feature<Point> => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: toPosition(point) },
  properties: { endpoint, label: TRAIL_ENDPOINT_LABELS[endpoint] },
});

/** 고른 등산로 강조선 양 끝의 "시작"·"끝" 표시 — 좌표의 첫 점·마지막 점 (F26). 좌표가 2개 미만이면 없다 */
export const buildTrailEndpointFeatures = (points: GeoPoint[]): Feature<Point>[] => {
  const first = points[0];
  const last = points.at(-1);

  if (points.length < 2 || !first || !last) {
    return [];
  }

  return [buildTrailEndpointFeature(first, TrailEndpoint.START), buildTrailEndpointFeature(last, TrailEndpoint.END)];
};

/** 고른 탈출로 (F28): 점선용 선 + 하산 지점 점(이름 label). 없거나 하산 지점이 없으면 빈 모음 */
export const buildEscapeRouteCollection = (route: EscapeRoute | null): FeatureCollection => {
  if (!route?.exit) {
    return createEmptyCollection();
  }

  return {
    type: 'FeatureCollection',
    features: [
      ...buildLineCollection(route.path).features,
      { ...buildPointFeature(route.exit.point), properties: { label: route.exit.name } },
    ],
  };
};

/** 급경사 구간 선 (F29): 구간마다 선 하나, 고른 구간은 selected = true */
export const buildSteepSectionCollection = (
  sections: readonly SteepSection[],
  selectedKey: number | null,
): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: sections
    .filter((section) => section.path.length >= 2)
    .map((section) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: section.path.map(toPosition) },
      properties: { key: section.key, selected: section.key === selectedKey },
    })),
});
