import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import type { FieldReportViewport } from '@renderer/service/FieldReportService';
import { fieldReportService, isFieldReportEnabled } from '@renderer/service/FieldReportService';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { buildFieldReportCollection } from './FieldReportLayers';
import { MapSourceId } from './MapSourceId';

const readViewport = (map: MaplibreMap): FieldReportViewport => {
  const bounds = map.getBounds();

  return {
    bounds: {
      minLat: bounds.getSouth(),
      minLng: bounds.getWest(),
      maxLat: bounds.getNorth(),
      maxLng: bounds.getEast(),
    },
    zoom: map.getZoom(),
  };
};

/**
 * 현장 제보 레이어 (F22, 데스크탑·웹·모바일 공용): 목록을 클러스터 소스에 반영하고,
 * 보이는 동안 지도 이동이 멈출 때마다(moveend) 현재 화면으로 불러오기를 예약한다(서비스가 디바운스·건너뛰기).
 * 레이어를 끄거나 지도가 내려가면 예약·진행 중인 조회를 취소한다.
 */
export const useFieldReportLayerSync = (map: MaplibreMap | null, isVisible: boolean): void => {
  const reports = useFieldReportStore((state) => state.reports);

  useEffect(() => {
    map?.getSource<GeoJSONSource>(MapSourceId.FIELD_REPORTS)?.setData(buildFieldReportCollection(reports));
  }, [map, reports]);

  useEffect(() => {
    if (!map || !isVisible || !isFieldReportEnabled()) {
      return undefined;
    }

    const handleMoveEnd = () => {
      fieldReportService.updateViewport(readViewport(map));
    };

    map.on('moveend', handleMoveEnd);
    handleMoveEnd();

    return () => {
      map.off('moveend', handleMoveEnd);
      fieldReportService.cancelViewport();
    };
  }, [map, isVisible]);
};
