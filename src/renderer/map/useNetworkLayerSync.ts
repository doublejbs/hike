import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { buildPoiCollection, buildTrailCollection, createEmptyCollection } from './FeatureBuilders';
import { MapSourceId } from './MapSourceId';

/** 등산로 네트워크(등산로·POI)를 GeoJSON 소스로 반영한다 */
export const useNetworkLayerSync = (map: MaplibreMap | null): void => {
  const network = useExploreStore((state) => state.network);

  useEffect(() => {
    if (!map) {
      return;
    }

    map.getSource<GeoJSONSource>(MapSourceId.TRAILS)?.setData(
      network ? buildTrailCollection(network.trails) : createEmptyCollection(),
    );
    map.getSource<GeoJSONSource>(MapSourceId.POIS)?.setData(
      network ? buildPoiCollection(network.pois) : createEmptyCollection(),
    );
  }, [map, network]);
};
