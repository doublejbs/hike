import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { ViewportTrailViewport } from '@renderer/service/ViewportTrailService';
import { viewportTrailService } from '@renderer/service/ViewportTrailService';

const readViewport = (map: MaplibreMap): ViewportTrailViewport => {
  const bounds = map.getBounds();

  return {
    bounds: {
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    },
    zoom: map.getZoom(),
  };
};

/**
 * 화면 영역 등산로 (F24, 데스크탑·웹): 지도 이동이 멈출 때마다(moveend) 현재 화면으로 불러오기를 예약한다
 * (서비스가 디바운스·줌·국내 범위·이미 받은 칸·가상 등산 중을 판단). 지도가 내려가면 예약을 취소한다.
 */
export const useViewportTrailSync = (map: MaplibreMap | null): void => {
  useEffect(() => {
    if (!map) {
      return undefined;
    }

    const handleMoveEnd = () => {
      viewportTrailService.updateViewport(readViewport(map));
    };

    map.on('moveend', handleMoveEnd);
    handleMoveEnd();

    return () => {
      map.off('moveend', handleMoveEnd);
      viewportTrailService.cancelViewport();
    };
  }, [map]);
};
