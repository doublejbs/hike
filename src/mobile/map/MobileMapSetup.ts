import type { GeoJSONSource } from 'maplibre-gl';
import { Map as MaplibreMap } from 'maplibre-gl';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import { buildLineCollection } from '@renderer/map/FeatureBuilders';
import { DEM_ATTRIBUTION } from '@renderer/map/MapStyle';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { configureMapWorker } from '@renderer/map/MapWorker';
import { computePathBounds } from '@mobile/util/MobilePlanDetail';
import { createMobileMapStyle } from './MobileMapStyle';

/** 경로가 없을 때 보이는 한반도 전체 시점 (데스크탑 초기 시점과 같은 중심) */
const FALLBACK_CENTER: [number, number] = [127.75, 36.2];
const FALLBACK_ZOOM = 6.3;
/** 경로 맞춤 여백 (px) */
const FIT_PADDING = 40;
/** 짧은 경로에서 너무 가까이 들어가지 않게 한다 (데스크탑 fitToPath와 같은 상한) */
const FIT_MAX_ZOOM = 15;
const LOCAL_IDEOGRAPH_FONT =
  "'Apple SD Gothic Neo', 'Pretendard', 'Malgun Gothic', 'Noto Sans KR', sans-serif";

/**
 * 모바일 2D 지도 (계획 상세·산행 화면 공용): pitch 0, 손으로 회전·기울이기 없음 (두 손가락 확대·이동만).
 * 산행 화면의 진행 방향 회전은 코드로만 bearing을 바꾼다. 경로가 있으면 경로 전체가 보이게 시작한다.
 * 호출한 쪽이 화면을 나갈 때 map.remove()로 제거한다.
 */
export const createMobileMap = (container: HTMLElement, path: ElevatedPoint[]): MaplibreMap => {
  configureMapWorker();

  const bounds = computePathBounds(path);
  const map = new MaplibreMap({
    container,
    style: createMobileMapStyle(),
    ...(bounds
      ? { bounds, fitBoundsOptions: { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM } }
      : { center: FALLBACK_CENTER, zoom: FALLBACK_ZOOM }),
    pitch: 0,
    maxPitch: 0,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    // 음영기복이 지형 타일(DEM)을 쓰므로 그 출처를 함께 표기한다
    attributionControl: { compact: true, customAttribution: DEM_ATTRIBUTION },
    localIdeographFontFamily: LOCAL_IDEOGRAPH_FONT,
  });

  // 두 손가락 확대·이동은 두고 회전만 막는다
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();

  return map;
};

/** 경로 선을 바꾼다. shouldFit이면 경로 전체가 보이게 맞춘다 (스타일을 불러온 뒤에만 호출) */
export const showMobileRoute = (map: MaplibreMap, path: ElevatedPoint[], shouldFit: boolean): void => {
  map.getSource<GeoJSONSource>(MapSourceId.ROUTE)?.setData(buildLineCollection(path));

  if (!shouldFit) {
    return;
  }

  const bounds = computePathBounds(path);

  if (bounds) {
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, duration: 0 });
  }
};
