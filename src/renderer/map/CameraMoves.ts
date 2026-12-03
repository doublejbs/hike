import { LngLatBounds } from 'maplibre-gl';
import type { GeoPoint } from '@shared/model/GeoPoint';
import { getMap } from './MapRegistry';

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
