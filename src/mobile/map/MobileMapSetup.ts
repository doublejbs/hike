import type { ControlPosition, GeoJSONSource } from 'maplibre-gl';
import { AttributionControl, Map as MaplibreMap } from 'maplibre-gl';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import { buildLineCollection } from '@renderer/map/FeatureBuilders';
import { DEM_ATTRIBUTION } from '@renderer/map/MapStyle';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { configureMapWorker } from '@renderer/map/MapWorker';
import { MobileMapViewMode } from '@mobile/model/MobileMapViewMode';
import { resolveMapViewModeCamera } from '@mobile/util/MapViewModeCamera';
import type { MapViewModeCamera } from '@mobile/util/MapViewModeCamera';
import { computePathBounds } from '@mobile/util/MobilePlanDetail';
import { createMobileMapStyle } from './MobileMapStyle';

/** 경로가 없을 때 보이는 한반도 전체 시점 (데스크탑 초기 시점과 같은 중심) */
const FALLBACK_CENTER: [number, number] = [127.75, 36.2];
const FALLBACK_ZOOM = 6.3;
/** 경로 맞춤 여백 (px) */
const FIT_PADDING = 40;

/** 짧은 경로에서 너무 가까이 들어가지 않게 한다 (데스크탑 fitToPath와 같은 상한 — 계획 상세의 경로 맞춤도 같이 쓴다) */
export const MOBILE_MAP_FIT_MAX_ZOOM = 15;
/** MapLibre 접힌 출처 표기가 펼쳐진 상태임을 나타내는 클래스 */
const ATTRIBUTION_EXPANDED_CLASS = 'maplibregl-compact-show';
const LOCAL_IDEOGRAPH_FONT =
  "'Apple SD Gothic Neo', 'Pretendard', 'Malgun Gothic', 'Noto Sans KR', sans-serif";

/**
 * 접힌 출처 표기를 처음부터 접어 둔다. MapLibre는 펼친 채(maplibregl-compact-show + open) 시작해
 * 첫 드래그에야 접으므로, 같은 상태(클래스·open 속성 없음)로 미리 바꾼다. (i) 버튼을 누르면 다시 펼쳐진다.
 */
const collapseAttribution = (map: MaplibreMap, position: ControlPosition): void => {
  const container = map.getContainer().querySelector(`.maplibregl-ctrl-${position} .maplibregl-ctrl-attrib`);

  if (container === null) {
    return;
  }

  container.classList.remove(ATTRIBUTION_EXPANDED_CLASS);
  container.removeAttribute('open');
};

/** createMobileMap 선택 사항 */
export interface MobileMapOptions {
  /** 출처 표기 위치. 없으면 MapLibre 기본 위치(오른쪽 아래) */
  attributionPosition?: ControlPosition;
  /** 처음 보기 방식. 없으면 2D (3D 지형은 스타일을 불러온 뒤 applyMobileTerrain으로 켠다) */
  viewMode?: MobileMapViewMode;
}

/**
 * 모드별 기울이기·회전 제스처를 맞춘다 (docs/MobileSpec.md 15.2).
 * 2D: 두 손가락 확대·이동만 (회전·기울이기 막음), 3D: 두 손가락 기울이기·회전 허용.
 * 최대 기울기(maxPitch)는 부른 쪽이 따로 맞춘다 — 2D로 펼 때 maxPitch 0을 먼저 걸면 남은 기울기가 한 번에 펴지므로
 */
export const applyMobileMapGestures = (map: MaplibreMap, camera: MapViewModeCamera): void => {
  if (camera.isPitchRotateEnabled) {
    map.touchPitch.enable();
    map.touchZoomRotate.enableRotation();
    map.dragRotate.enable();
    map.keyboard.enableRotation();

    return;
  }

  map.touchPitch.disable();
  map.touchZoomRotate.disableRotation();
  map.dragRotate.disable();
  map.keyboard.disableRotation();
};

/** 3D 지형을 켜거나 끈다 (스타일을 불러온 뒤에만). 끄면 지형 타일을 더 받지 않는다 */
export const applyMobileTerrain = (map: MaplibreMap, camera: MapViewModeCamera): void => {
  map.setTerrain(
    camera.terrainExaggeration === null
      ? null
      : { source: MapSourceId.DEM_TERRAIN, exaggeration: camera.terrainExaggeration },
  );
};

/**
 * 모바일 지도 (계획 상세 = 현재 위치 화면). 2D(기본): pitch 0, 손으로 회전·기울이기 없음 (두 손가락 확대·이동만),
 * 진행 방향 회전은 코드로만 bearing을 바꾼다. 3D(viewMode): 60° 기울기, 두 손가락 기울이기·회전 허용 — 지형은 불러온 뒤 켠다.
 * 경로가 있으면 경로 전체가 보이게 시작한다.
 * 출처 표기는 접힌 형태이며, attributionPosition을 주면 그 위치에 접힌 채로 붙인다 (계획 상세 — 오른쪽 위).
 * 호출한 쪽이 화면을 나갈 때 map.remove()로 제거한다.
 */
export const createMobileMap = (
  container: HTMLElement,
  path: ElevatedPoint[],
  options: MobileMapOptions = {},
): MaplibreMap => {
  configureMapWorker();

  const { attributionPosition, viewMode = MobileMapViewMode.FLAT_2D } = options;
  const camera = resolveMapViewModeCamera(viewMode);

  const bounds = computePathBounds(path);
  const map = new MaplibreMap({
    container,
    style: createMobileMapStyle(),
    ...(bounds
      ? { bounds, fitBoundsOptions: { padding: FIT_PADDING, maxZoom: MOBILE_MAP_FIT_MAX_ZOOM } }
      : { center: FALLBACK_CENTER, zoom: FALLBACK_ZOOM }),
    pitch: camera.pitch,
    maxPitch: camera.maxPitch,
    pitchWithRotate: false,
    // 음영기복이 지형 타일(DEM)을 쓰므로 그 출처를 함께 표기한다
    attributionControl:
      attributionPosition === undefined ? { compact: true, customAttribution: DEM_ATTRIBUTION } : false,
    localIdeographFontFamily: LOCAL_IDEOGRAPH_FONT,
  });

  // 2D: 두 손가락 확대·이동은 두고 회전·기울이기만 막는다. 3D: 기울이기·회전도 허용
  applyMobileMapGestures(map, camera);

  if (attributionPosition !== undefined) {
    map.addControl(
      new AttributionControl({ compact: true, customAttribution: DEM_ATTRIBUTION }),
      attributionPosition,
    );
    collapseAttribution(map, attributionPosition);
  }

  return map;
};

/** 경로 선을 그린다 (스타일을 불러온 뒤에만 호출). 시점 맞춤은 부른 쪽이 한다 */
export const showMobileRoute = (map: MaplibreMap, path: ElevatedPoint[]): void => {
  map.getSource<GeoJSONSource>(MapSourceId.ROUTE)?.setData(buildLineCollection(path));
};
