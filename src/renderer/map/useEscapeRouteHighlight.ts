import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import { selectCurrentEscapeRoute, useEscapeRouteStore } from '@renderer/state/EscapeRouteStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { buildEscapeRouteCollection } from './FeatureBuilders';
import { MapSourceId } from './MapSourceId';

/**
 * 경로 탭에서 고른 탈출로를 점선으로, 하산 지점을 원·이름으로 지도에 그린다 (F28-D). 고른 행이 없으면 지운다.
 * 경로를 고치면 다시 계산하기 전(디바운스 동안)에도 이전 경로의 강조를 바로 지운다
 */
export const useEscapeRouteHighlight = (map: MaplibreMap | null): void => {
  const waypoints = useRouteStore((state) => state.waypoints);
  const route = useEscapeRouteStore((state) => selectCurrentEscapeRoute(state, waypoints));

  useEffect(() => {
    if (!map) {
      return;
    }

    map.getSource<GeoJSONSource>(MapSourceId.ESCAPE_ROUTE)?.setData(buildEscapeRouteCollection(route));
  }, [map, route]);
};
