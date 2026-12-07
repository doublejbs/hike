import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { EaseToOptions, GeoJSONSource, Map as MaplibreMap, PaddingOptions } from 'maplibre-gl';
import { Marker } from 'maplibre-gl';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import type { LocationFix } from '@shared/model/LocationFix';
import { MobileMapLayerId } from '@mobile/model/MobileMapLayerId';
import { MobileMapSourceId } from '@mobile/model/MobileMapSourceId';
import { buildAccuracyCircle, createEmptyAccuracyCircle } from '@mobile/util/HikingMapGeometry';
import { createMobileMap, showMobileRoute } from './MobileMapSetup';

/** 산행 지도에 넘기는 화면 상태 */
export interface HikingMapViewState {
  /** 마지막으로 받은 위치 (거른 점 포함). 없으면 점·원을 숨긴다 */
  fix: LocationFix | null;
  /** 진행 방향 (0–360°). 모르면 null (방향 표시를 숨긴다) */
  heading: number | null;
  /** 따라가기: 내 위치를 중심에 둔다 */
  isFollowing: boolean;
  /** 진행 방향 회전 (false면 북쪽 고정) */
  isHeadingUp: boolean;
}

/** 따라가기를 처음 켤 때 들어가는 줌 (등산로가 보이는 축척) */
const FOLLOW_ZOOM = 16;
const CAMERA_DURATION_MS = 400;
/** 이 각도(°) 미만의 방향 변화로는 지도를 돌리지 않는다 (흔들림 방지) */
const MIN_BEARING_CHANGE_DEGREES = 2;
const NORTH_UP_BEARING = 0;
const ACCURACY_FILL_COLOR = '#4c90f0';
const ACCURACY_FILL_OPACITY = 0.14;
const ACCURACY_LINE_OPACITY = 0.5;
const MARKER_NO_HEADING_CLASS = 'm-location-marker--no-heading';
/** 출처 표기는 오른쪽 위 (아래는 정보 덩어리가 덮는다) */
const ATTRIBUTION_POSITION = 'top-right';

/** 두 방위 사이의 최소 각도 차 (0–180°) */
const computeBearingDelta = (a: number, b: number): number => {
  const delta = Math.abs((((a - b) % 360) + 360) % 360);

  return Math.min(delta, 360 - delta);
};

/** 상태 막대·다이내믹 아일랜드 높이(px): CSS 변수 --m-safe-top(env)을 실제 길이로 풀어 잰다 */
const measureSafeTopInset = (container: HTMLElement): number => {
  const probe = document.createElement('div');

  probe.style.cssText =
    'position:absolute;top:0;left:0;width:0;height:var(--m-safe-top, 0px);visibility:hidden;';
  container.append(probe);

  const inset = probe.getBoundingClientRect().height;

  probe.remove();

  return Math.round(inset);
};

/**
 * 보이는 화면을 그대로 둔 채 padding만 바꾼다: 새 padding의 중심 자리에 지금 보이는 지점을 중심으로 삼는다
 * (padding만 바꾸면 중심 좌표가 새 자리로 옮겨 가 화면이 밀린다)
 */
const applyPaddingInPlace = (map: MaplibreMap, padding: Required<PaddingOptions>): void => {
  const container = map.getContainer();
  const centerX = padding.left + (container.clientWidth - padding.left - padding.right) / 2;
  const centerY = padding.top + (container.clientHeight - padding.top - padding.bottom) / 2;
  const center = map.unproject([centerX, centerY]);

  map.jumpTo({ center, padding });
};

/** 두 padding이 같은지 (위·아래·왼쪽·오른쪽) */
const isSamePadding = (a: PaddingOptions, b: PaddingOptions): boolean =>
  a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right;

/** 내 위치 점 + 진행 방향 쐐기 (스타일은 Mobile.css 클래스 — 인라인 <style> 없음) */
const createMarkerElement = (): HTMLElement => {
  const element = document.createElement('div');
  const heading = document.createElement('div');
  const dot = document.createElement('div');

  element.className = `m-location-marker ${MARKER_NO_HEADING_CLASS}`;
  element.setAttribute('aria-hidden', 'true');
  heading.className = 'm-location-marker__heading';
  dot.className = 'm-location-marker__dot';
  element.append(heading, dot);

  return element;
};

/** 정확도 원 소스·레이어 (경로 선 위, 내 위치 점 아래) */
const addAccuracyLayers = (map: MaplibreMap): void => {
  map.addSource(MobileMapSourceId.LOCATION_ACCURACY, { type: 'geojson', data: createEmptyAccuracyCircle() });
  map.addLayer({
    id: MobileMapLayerId.LOCATION_ACCURACY_FILL,
    type: 'fill',
    source: MobileMapSourceId.LOCATION_ACCURACY,
    paint: { 'fill-color': ACCURACY_FILL_COLOR, 'fill-opacity': ACCURACY_FILL_OPACITY },
  });
  map.addLayer({
    id: MobileMapLayerId.LOCATION_ACCURACY_LINE,
    type: 'line',
    source: MobileMapSourceId.LOCATION_ACCURACY,
    paint: { 'line-color': ACCURACY_FILL_COLOR, 'line-opacity': ACCURACY_LINE_OPACITY, 'line-width': 1 },
  });
};

/**
 * 산행 화면 지도 (docs/MobileSpec.md 12.6).
 * - 계획 상세와 같은 2D 지도·경로 선(MobileMapSetup)에 정확도 원(GeoJSON)과 내 위치 점·방향(Marker)을 더한다.
 * - 따라가기면 내 위치를 중심에 두고, 진행 방향 회전이면 bearing을 진행 방향으로 돌린다.
 * - 아래 정보 덩어리(bottomInset px)와 상태 막대를 지도 padding으로 빼서, 따라가기 중심을 가리지 않는 위쪽 영역 가운데로 맞춘다.
 * - 사용자가 지도를 끌면(dragstart) onUserPan — 화면 상태가 따라가기를 끈다.
 * - 언마운트하면 map.remove()로 마커·리스너까지 제거한다.
 */
export const useMobileHikingMap = (
  containerRef: RefObject<HTMLDivElement | null>,
  path: ElevatedPoint[],
  viewState: HikingMapViewState,
  bottomInset: number,
  onUserPan: () => void,
): void => {
  const mapRef = useRef<MaplibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const isLoadedRef = useRef(false);
  const isMarkerShownRef = useRef(false);
  const hasZoomedToFixRef = useRef(false);
  const pathRef = useRef(path);
  const viewStateRef = useRef(viewState);
  const bottomInsetRef = useRef(bottomInset);
  const safeTopInsetRef = useRef(0);
  const onUserPanRef = useRef(onUserPan);

  useEffect(() => {
    pathRef.current = path;
    viewStateRef.current = viewState;
    bottomInsetRef.current = bottomInset;
    onUserPanRef.current = onUserPan;
  });

  /** 최신 화면 상태를 지도에 반영한다 (불러오기 전이면 load 처리가 반영한다) */
  const syncLocationRef = useRef(() => {
    const map = mapRef.current;
    const marker = markerRef.current;

    if (map === null || marker === null || !isLoadedRef.current) {
      return;
    }

    const { fix, heading, isFollowing, isHeadingUp } = viewStateRef.current;

    map
      .getSource<GeoJSONSource>(MobileMapSourceId.LOCATION_ACCURACY)
      ?.setData(fix === null ? createEmptyAccuracyCircle() : buildAccuracyCircle(fix, fix.accuracy));

    if (fix === null) {
      marker.remove();
      isMarkerShownRef.current = false;
    } else {
      marker.setLngLat([fix.lng, fix.lat]);

      // addTo는 DOM을 다시 붙이므로 처음 한 번만
      if (!isMarkerShownRef.current) {
        marker.addTo(map);
        isMarkerShownRef.current = true;
      }
    }

    marker.setRotation(heading ?? 0);
    marker.getElement().classList.toggle(MARKER_NO_HEADING_CLASS, heading === null);

    const targetBearing = isHeadingUp ? (heading ?? map.getBearing()) : NORTH_UP_BEARING;
    const camera: EaseToOptions = { duration: CAMERA_DURATION_MS };
    const padding: Required<PaddingOptions> = {
      top: safeTopInsetRef.current,
      bottom: bottomInsetRef.current,
      left: 0,
      right: 0,
    };
    let shouldMove = false;

    const isCentering = isFollowing && fix !== null;

    // 정보 덩어리 높이가 바뀌면 padding도 바꾼다: 따라가는 중이면 중심과 함께 옮기고(가리지 않게),
    // 아니면 사용자가 보던 화면이 밀리지 않게 제자리에서 바꾼다
    if (!isSamePadding(map.getPadding(), padding)) {
      if (isCentering) {
        camera.padding = padding;
        shouldMove = true;
      } else {
        applyPaddingInPlace(map, padding);
      }
    }

    if (computeBearingDelta(map.getBearing(), targetBearing) >= MIN_BEARING_CHANGE_DEGREES) {
      camera.bearing = targetBearing;
      shouldMove = true;
    }

    if (isFollowing && fix !== null) {
      camera.center = [fix.lng, fix.lat];
      shouldMove = true;

      if (!hasZoomedToFixRef.current) {
        hasZoomedToFixRef.current = true;
        camera.zoom = Math.max(map.getZoom(), FOLLOW_ZOOM);
      }
    }

    if (shouldMove) {
      map.easeTo(camera);
    }
  });

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return undefined;
    }

    const map = createMobileMap(container, pathRef.current, { attributionPosition: ATTRIBUTION_POSITION });
    // 지도와 함께 돌도록 map 기준으로 회전한다 (진행 방향 회전 모드에서는 쐐기가 화면 위를 향한다)
    const marker = new Marker({
      element: createMarkerElement(),
      rotationAlignment: 'map',
      pitchAlignment: 'map',
    });

    mapRef.current = map;
    markerRef.current = marker;
    isLoadedRef.current = false;
    isMarkerShownRef.current = false;
    hasZoomedToFixRef.current = false;
    safeTopInsetRef.current = measureSafeTopInset(container);

    map.on('load', () => {
      isLoadedRef.current = true;
      showMobileRoute(map, pathRef.current, true);
      addAccuracyLayers(map);
      syncLocationRef.current();
    });

    // 손으로 끌 때만 생긴다 (easeTo 같은 코드 이동은 dragstart를 만들지 않는다)
    map.on('dragstart', () => {
      onUserPanRef.current();
    });

    return () => {
      mapRef.current = null;
      markerRef.current = null;
      isLoadedRef.current = false;
      marker.remove();
      map.remove();
    };
  }, [containerRef]);

  const { fix, heading, isFollowing, isHeadingUp } = viewState;

  useEffect(() => {
    syncLocationRef.current();
  }, [fix, heading, isFollowing, isHeadingUp, bottomInset]);
};
