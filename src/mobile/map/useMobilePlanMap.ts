import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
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

/** 경로 선을 바꾸고 경로 전체가 보이게 맞춘다 (스타일을 불러온 뒤에만 호출) */
const showRoute = (map: MaplibreMap, path: ElevatedPoint[]): void => {
  map.getSource<GeoJSONSource>(MapSourceId.ROUTE)?.setData(buildLineCollection(path));

  const bounds = computePathBounds(path);

  if (bounds) {
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, duration: 0 });
  }
};

/**
 * 계획 상세 지도.
 * - 지도는 컨테이너가 마운트될 때 한 번 2D(pitch 0, 회전 없음)로 만들고, 언마운트하면 map.remove()로 제거한다
 *   (리스너도 함께 정리된다 — StrictMode 이중 마운트에서도 인스턴스가 남지 않는다).
 * - 경로 선·맞춤은 routeKey(계획 id + 수정일)가 바뀔 때만 다시 그린다 — 목록을 다시 읽어 같은 계획의 객체만 바뀌면 그대로 둔다.
 */
export const useMobilePlanMap = (
  containerRef: RefObject<HTMLDivElement | null>,
  path: ElevatedPoint[],
  routeKey: string,
): void => {
  const mapRef = useRef<MaplibreMap | null>(null);
  const isLoadedRef = useRef(false);
  const pathRef = useRef(path);

  // 최신 경로는 ref로 넘긴다 (지도 생성·load 처리가 경로 객체에 묶이지 않게)
  useEffect(() => {
    pathRef.current = path;
  });

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return undefined;
    }

    configureMapWorker();

    const bounds = computePathBounds(pathRef.current);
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

    mapRef.current = map;
    isLoadedRef.current = false;

    // 두 손가락 확대·이동은 두고 회전만 막는다
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();

    map.on('load', () => {
      isLoadedRef.current = true;
      showRoute(map, pathRef.current);
    });

    return () => {
      mapRef.current = null;
      isLoadedRef.current = false;
      map.remove();
    };
  }, [containerRef]);

  // 같은 화면에서 계획 내용이 바뀌면(routeKey) 경로를 다시 그린다. 불러오기 전이면 load 처리가 최신 경로를 그린다
  useEffect(() => {
    const map = mapRef.current;

    if (map === null || !isLoadedRef.current) {
      return;
    }

    showRoute(map, pathRef.current);
  }, [routeKey]);
};
