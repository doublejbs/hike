import { useEffect, useRef } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import { Marker } from 'maplibre-gl';
import { FlythroughMode } from '@renderer/model/FlythroughMode';
import { InspectorTab } from '@renderer/model/InspectorTab';
import { ObjectType } from '@renderer/model/ObjectType';
import { concatLegs } from '@renderer/service/RouteGeometry';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useUiStore } from '@renderer/state/UiStore';
import { buildLineCollection } from './FeatureBuilders';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';
import {
  ROUTE_CASING_OPACITY,
  ROUTE_CASING_WIDTH,
  ROUTE_GLOW_OPACITY,
  ROUTE_GLOW_WIDTH,
  ROUTE_LINE_WIDTH,
} from './MapStyle';

/**
 * 1인칭 가상 등산에서는 카메라 바로 앞의 선이 원근으로 크게 부풀므로 가는 안내선으로 바꾼다.
 * (폭은 화면 px 기준이지만 기울어진 지형에서는 가까울수록 넓게 그려진다)
 */
const FIRST_PERSON_ROUTE_LINE_WIDTH = 1.2;
const FIRST_PERSON_ROUTE_CASING_WIDTH = 2.2;
const FIRST_PERSON_ROUTE_CASING_OPACITY = 0.5;
const FIRST_PERSON_ROUTE_GLOW_OPACITY = 0;
/** 지형에 가려진 웨이포인트 마커의 불투명도 (maplibre는 문자열로 받는다) */
const WAYPOINT_COVERED_OPACITY = '0.4';

const applyRouteLineStyle = (map: MaplibreMap, isThin: boolean): void => {
  map.setPaintProperty(MapLayerId.ROUTE_LINE, 'line-width', isThin ? FIRST_PERSON_ROUTE_LINE_WIDTH : ROUTE_LINE_WIDTH);
  map.setPaintProperty(
    MapLayerId.ROUTE_CASING,
    'line-width',
    isThin ? FIRST_PERSON_ROUTE_CASING_WIDTH : ROUTE_CASING_WIDTH,
  );
  map.setPaintProperty(
    MapLayerId.ROUTE_CASING,
    'line-opacity',
    isThin ? FIRST_PERSON_ROUTE_CASING_OPACITY : ROUTE_CASING_OPACITY,
  );
  map.setPaintProperty(MapLayerId.ROUTE_GLOW, 'line-width', isThin ? FIRST_PERSON_ROUTE_LINE_WIDTH : ROUTE_GLOW_WIDTH);
  map.setPaintProperty(MapLayerId.ROUTE_GLOW, 'line-opacity', isThin ? FIRST_PERSON_ROUTE_GLOW_OPACITY : ROUTE_GLOW_OPACITY);
};

const createWaypointElement = (index: number, count: number, onSelect: () => void): HTMLElement => {
  const element = document.createElement('button');
  const isStart = index === 0;
  const isEnd = count > 1 && index === count - 1;

  element.type = 'button';
  element.className = `waypoint-marker${isStart ? ' waypoint-marker--start' : ''}${isEnd ? ' waypoint-marker--end' : ''}`;
  element.textContent = String(index + 1);
  element.title = isStart ? '출발' : isEnd ? '도착' : `경유점 ${index + 1}`;
  element.addEventListener('click', (event) => {
    event.stopPropagation();
    onSelect();
  });

  return element;
};

/** 경로 선형과 번호 경유점 마커를 지도에 반영한다 */
export const useRouteLayerSync = (map: MaplibreMap | null): void => {
  const legs = useRouteStore((state) => state.legs);
  const waypoints = useRouteStore((state) => state.waypoints);
  const isFirstPersonFlythrough = useFlythroughStore(
    (state) => state.isActive && state.mode === FlythroughMode.FIRST_PERSON,
  );
  const markersRef = useRef<Marker[]>([]);

  useEffect(() => {
    if (!map) {
      return undefined;
    }

    applyRouteLineStyle(map, isFirstPersonFlythrough);

    return () => {
      try {
        applyRouteLineStyle(map, false);
      } catch {
        // 지도가 먼저 제거된 경우(언마운트) 복원할 대상이 없다
      }
    };
  }, [map, isFirstPersonFlythrough]);

  useEffect(() => {
    if (!map) {
      return;
    }

    map.getSource<GeoJSONSource>(MapSourceId.ROUTE)?.setData(buildLineCollection(concatLegs(legs)));
  }, [map, legs]);

  useEffect(() => {
    if (!map) {
      return undefined;
    }

    markersRef.current = waypoints.map((waypoint, index) => {
      const handleSelect = () => {
        useSelectionStore.getState().select({ type: ObjectType.WAYPOINT, id: String(index) });
        useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
      };

      return new Marker({
        element: createWaypointElement(index, waypoints.length, handleSelect),
        opacityWhenCovered: WAYPOINT_COVERED_OPACITY,
      })
        .setLngLat([waypoint.point.lng, waypoint.point.lat])
        .addTo(map);
    });

    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
    };
  }, [map, waypoints]);
};
