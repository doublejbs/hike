import { LngLatBounds } from 'maplibre-gl';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { PlaceCameraMoveKind } from '@renderer/model/PlaceCameraMoveKind';
import { decidePlaceCameraMove, PLACE_FIT_PADDING, PLACE_MAX_ZOOM } from '@renderer/util/PlaceCameraMove';
import { getMap } from './MapRegistry';

const PLACE_MOVE_DURATION_MS = 1600;

/** 산 선택 시 연출: 정상을 향해 비스듬히 내려다보는 3D 시점 */
export const flyToSummit = (summit: GeoPoint): void => {
  const map = getMap();

  if (!map) {
    return;
  }

  map.flyTo({
    center: [summit.lng, summit.lat],
    zoom: 13.6,
    pitch: 70,
    bearing: map.getBearing() === 0 ? -28 : map.getBearing(),
    duration: 3400,
    curve: 1.6,
    essential: true,
  });
};

export const flyToPoint = (point: GeoPoint, zoom = 15.2): void => {
  const map = getMap();

  if (!map) {
    return;
  }

  map.flyTo({
    center: [point.lng, point.lat],
    zoom: Math.max(map.getZoom(), zoom),
    pitch: Math.max(map.getPitch(), 55),
    duration: 1400,
    essential: true,
  });
};

export const fitToPath = (points: GeoPoint[]): void => {
  const map = getMap();
  const first = points[0];

  if (!map || !first) {
    return;
  }

  const bounds = points.reduce(
    (accumulator, point) => accumulator.extend([point.lng, point.lat]),
    new LngLatBounds([first.lng, first.lat], [first.lng, first.lat]),
  );

  map.fitBounds(bounds, { padding: 80, pitch: 55, duration: 1800, maxZoom: 15, essential: true });
};

/** 지명 검색 결과로 지도만 옮긴다: 범위가 있으면 fitBounds, 없거나 아주 작으면 점으로 flyTo (지금 기울기·방위 유지) */
export const moveCameraToPlace = (place: Pick<GeocodeResult, 'point' | 'bounds'>): void => {
  const map = getMap();

  if (!map) {
    return;
  }

  const move = decidePlaceCameraMove(place);

  if (move.kind === PlaceCameraMoveKind.FIT_BOUNDS) {
    const { south, north, west, east } = move.bounds;

    map.fitBounds(new LngLatBounds([west, south], [east, north]), {
      padding: PLACE_FIT_PADDING,
      maxZoom: PLACE_MAX_ZOOM,
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      duration: PLACE_MOVE_DURATION_MS,
      essential: true,
    });

    return;
  }

  map.flyTo({
    center: [move.point.lng, move.point.lat],
    zoom: PLACE_MAX_ZOOM,
    duration: PLACE_MOVE_DURATION_MS,
    essential: true,
  });
};
