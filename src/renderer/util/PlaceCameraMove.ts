import type { BoundingBox } from '@shared/model/BoundingBox';
import type { GeoPoint } from '@shared/model/GeoPoint';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import { PlaceCameraMoveKind } from '@renderer/model/PlaceCameraMoveKind';

/** 남북·동서 폭이 모두 이보다 작은 범위(약 200 m)는 점으로 다룬다 */
export const MIN_PLACE_BOUNDS_SPAN_DEG = 0.002;
/** 지명으로 이동할 때 최대(점 이동) 줌 */
export const PLACE_MAX_ZOOM = 15;
/** 범위에 맞출 때 화면 가장자리 여백 (px) */
export const PLACE_FIT_PADDING = 80;

export type PlaceCameraMove =
  | { kind: PlaceCameraMoveKind.FIT_BOUNDS; bounds: BoundingBox }
  | { kind: PlaceCameraMoveKind.FLY_TO; point: GeoPoint };

/** 범위가 있고 충분히 크면 fitBounds, 없거나 아주 작으면 점으로 flyTo */
export const decidePlaceCameraMove = (place: Pick<GeocodeResult, 'point' | 'bounds'>): PlaceCameraMove => {
  const { bounds, point } = place;

  if (!bounds) {
    return { kind: PlaceCameraMoveKind.FLY_TO, point };
  }

  const latSpan = bounds.north - bounds.south;
  const lngSpan = bounds.east - bounds.west;

  if (latSpan < MIN_PLACE_BOUNDS_SPAN_DEG && lngSpan < MIN_PLACE_BOUNDS_SPAN_DEG) {
    return { kind: PlaceCameraMoveKind.FLY_TO, point };
  }

  return { kind: PlaceCameraMoveKind.FIT_BOUNDS, bounds };
};
