import { useEffect } from 'react';
import type { MapMouseEvent, Map as MaplibreMap, PointLike } from 'maplibre-gl';
import { zoomIntoCluster } from '@renderer/map/ClusterZoom';
import { FIELD_REPORT_INTERACTIVE_LAYERS } from '@renderer/map/FieldReportLayers';
import { MapLayerId } from '@renderer/map/MapLayerId';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';

/** 손가락 탭 판정 여유 (px) — 마우스보다 넓게 */
const TAP_TOLERANCE = 14;

/**
 * 모바일 지도에서 현장 제보 마커를 누르면 제보 시트를 열고, 클러스터를 누르면 펼쳐지는 줌까지 확대한다 (docs/MobileSpec.md 16).
 * 작성 중(십자선·작성 시트)에는 마커를 열지 않는다.
 */
export const useMobileFieldReportTap = (map: MaplibreMap | null): void => {
  useEffect(() => {
    if (!map) {
      return undefined;
    }

    const handleClick = (event: MapMouseEvent) => {
      if (useFieldReportStore.getState().step !== FieldReportComposeStep.NONE) {
        return;
      }

      const layers = FIELD_REPORT_INTERACTIVE_LAYERS.filter((layer) => map.getLayer(layer));
      const box: [PointLike, PointLike] = [
        [event.point.x - TAP_TOLERANCE, event.point.y - TAP_TOLERANCE],
        [event.point.x + TAP_TOLERANCE, event.point.y + TAP_TOLERANCE],
      ];
      const features = layers.length > 0 ? map.queryRenderedFeatures(box, { layers: [...layers] }) : [];
      const reportFeature = features.find((feature) => feature.layer.id === MapLayerId.FIELD_REPORT_CIRCLE);
      const clusterFeature = features.find((feature) => feature.layer.id === MapLayerId.FIELD_REPORT_CLUSTER);

      if (reportFeature) {
        const id = String(reportFeature.properties.id);

        if (useFieldReportStore.getState().reports.some((report) => report.id === id)) {
          useFieldReportStore.getState().selectReport(id);
        }

        return;
      }

      if (clusterFeature) {
        void zoomIntoCluster(map, clusterFeature, MapSourceId.FIELD_REPORTS);
      }
    };

    map.on('click', handleClick);

    return () => {
      map.off('click', handleClick);
    };
  }, [map]);
};
