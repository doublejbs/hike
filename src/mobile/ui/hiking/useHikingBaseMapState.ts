import { useState } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { useMobileOfflineBaseMap } from '@mobile/map/useMobileOfflineBaseMap';

/**
 * 계획 상세 지도의 배경 지도: 스타일을 불러온 지도를 받아 두고, 온라인·오프라인에 따라 위성영상/일반 지도를 바꾼다 (17.6).
 * 받은 지도는 다른 쪽(현장 제보 — onMapReady)에도 그대로 넘긴다
 */
export const useHikingBaseMapState = (isOnline: boolean, onMapReady: (map: MaplibreMap | null) => void) => {
  const [map, setMap] = useState<MaplibreMap | null>(null);

  useMobileOfflineBaseMap(map, isOnline);

  const handleMapReady = (readyMap: MaplibreMap | null) => {
    setMap(readyMap);
    onMapReady(readyMap);
  };

  return { handleMapReady };
};
