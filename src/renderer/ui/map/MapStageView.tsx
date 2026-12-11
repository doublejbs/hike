import { useRef } from 'react';
import { useFieldReportLayerSync } from '@renderer/map/useFieldReportLayerSync';
import { useFlythroughController } from '@renderer/map/useFlythroughController';
import { useBuildingLayerSync } from '@renderer/map/useBuildingLayerSync';
import { useEastWestTrailLayerSync } from '@renderer/map/useEastWestTrailLayerSync';
import { useEscapeRouteHighlight } from '@renderer/map/useEscapeRouteHighlight';
import { useHoverMarker } from '@renderer/map/useHoverMarker';
import { useLayerControlSync } from '@renderer/map/useLayerControlSync';
import { useMapInstance } from '@renderer/map/useMapInstance';
import { useMapPointerHandlers } from '@renderer/map/useMapPointerHandlers';
import { useMapStatusSync } from '@renderer/map/useMapStatusSync';
import { useNetworkLayerSync } from '@renderer/map/useNetworkLayerSync';
import { usePlaceMarker } from '@renderer/map/usePlaceMarker';
import { usePhotoLayerSync } from '@renderer/map/usePhotoLayerSync';
import { useRouteLayerSync } from '@renderer/map/useRouteLayerSync';
import { useSceneClockSync } from '@renderer/map/useSceneClockSync';
import { useSceneLightingSync } from '@renderer/map/useSceneLightingSync';
import { useSelectionHighlight } from '@renderer/map/useSelectionHighlight';
import { useSlopeAnalysisHighlight } from '@renderer/map/useSlopeAnalysisHighlight';
import { useSummitMarker } from '@renderer/map/useSummitMarker';
import { useTreeLayerSync } from '@renderer/map/useTreeLayerSync';
import { useViewportTrailSync } from '@renderer/map/useViewportTrailSync';
import { LayerId } from '@renderer/model/LayerId';
import { MapOverlayVariant } from '@renderer/model/MapOverlayVariant';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { CompactMapOverlaysView } from '@renderer/ui/compact/CompactMapOverlaysView';
import { MapOverlaysView } from './MapOverlaysView';

interface Props {
  /** 오버레이 배치 (기본 넓은 화면 — 좁은 화면은 F33) */
  variant?: MapOverlayVariant;
}

/** 3D 지도 스테이지: MapLibre 인스턴스와 데이터 동기화 훅, 오버레이 UI */
export const MapStageView = ({ variant = MapOverlayVariant.FULL }: Props) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const map = useMapInstance(containerRef);
  const isFieldReportLayerOn = useLayerStore((state) => state.visibility[LayerId.FIELD_REPORTS]);
  const isEditingRoute = useRouteStore((state) => state.isEditing);

  useLayerControlSync(map);
  useNetworkLayerSync(map);
  useViewportTrailSync(map);
  useEastWestTrailLayerSync(map);
  usePhotoLayerSync(map);
  useFieldReportLayerSync(map, isFieldReportLayerOn);
  useRouteLayerSync(map);
  useSummitMarker(map);
  usePlaceMarker(map);
  useSelectionHighlight(map);
  useEscapeRouteHighlight(map);
  useSlopeAnalysisHighlight(map);
  useHoverMarker(map);
  useMapPointerHandlers(map);
  useMapStatusSync(map);
  useFlythroughController(map);
  useSceneClockSync();
  useSceneLightingSync(map);
  useTreeLayerSync(map);
  useBuildingLayerSync(map);

  return (
    <section className={`map-stage${isEditingRoute ? ' map-stage--editing' : ''}`} aria-label="3D 지도">
      <div ref={containerRef} className="map-stage__canvas" />
      {variant === MapOverlayVariant.COMPACT ? <CompactMapOverlaysView /> : <MapOverlaysView map={map} />}
    </section>
  );
};
