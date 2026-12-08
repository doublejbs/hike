import { useEffect } from 'react';
import type { MapGeoJSONFeature, MapMouseEvent, Map as MaplibreMap, PointLike } from 'maplibre-gl';
import { FieldReportComposeStep } from '@renderer/model/FieldReportComposeStep';
import { InspectorTab } from '@renderer/model/InspectorTab';
import { ObjectType } from '@renderer/model/ObjectType';
import { ToastLevel } from '@renderer/model/ToastLevel';
import { POI_OBJECT_TYPE } from '@renderer/data/ObjectCatalog';
import { canOpenEastWestTrailFromMap } from '@renderer/service/EastWestTrailPlan';
import { fieldReportService } from '@renderer/service/FieldReportService';
import { openEastWestTrailSection } from '@renderer/service/PlanService';
import { addWaypointAt } from '@renderer/service/RouteService';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { showToast } from '@renderer/state/ToastStore';
import { useUiStore } from '@renderer/state/UiStore';
import { EAST_WEST_TRAIL_MAP_CLICK_BLOCKED_MESSAGE } from '@renderer/util/EastWestTrailFormat';
import { zoomIntoCluster } from './ClusterZoom';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';

/** 클릭 판정 여유 (px) */
const HIT_TOLERANCE = 6;

/** 클릭·커서 판정 대상 레이어 (선은 보이는 선 대신 넓은 투명 선으로 판정한다) */
export const INTERACTIVE_LAYERS: readonly MapLayerId[] = [
  MapLayerId.FIELD_REPORT_CIRCLE,
  MapLayerId.FIELD_REPORT_CLUSTER,
  MapLayerId.PHOTO_SYMBOL,
  MapLayerId.PHOTO_CLUSTER,
  MapLayerId.POI_SYMBOL,
  MapLayerId.EAST_WEST_TRAIL_HIT,
  MapLayerId.TRAIL_HIT,
];

const toHitBox = (event: MapMouseEvent): [PointLike, PointLike] => [
  [event.point.x - HIT_TOLERANCE, event.point.y - HIT_TOLERANCE],
  [event.point.x + HIT_TOLERANCE, event.point.y + HIT_TOLERANCE],
];

const queryInteractive = (map: MaplibreMap, event: MapMouseEvent) => {
  const layers = INTERACTIVE_LAYERS.filter(
    (layer) => map.getLayer(layer) && map.getLayoutProperty(layer, 'visibility') !== 'none',
  );

  return layers.length > 0 ? map.queryRenderedFeatures(toHitBox(event), { layers }) : [];
};

/**
 * 동서트레일 선 클릭 (F19). 실수로 지금 경로를 잃지 않게, 경로가 없거나 저장하지 않은 동서트레일 구간일 때만 연다.
 * 그 밖에는 경로를 건드리지 않고 목록에서 고르라고 안내한다
 */
const handleEastWestTrailClick = (feature: MapGeoJSONFeature): void => {
  const sectionNumber = feature.properties.number;
  const section = useEastWestTrailStore.getState().sections.find((candidate) => candidate.number === sectionNumber);

  if (!section) {
    return;
  }

  const route = useRouteStore.getState();
  const canOpen = canOpenEastWestTrailFromMap({
    mountainId: useExploreStore.getState().mountain?.id ?? null,
    hasRoute: route.waypoints.length > 0 || route.path.length > 0,
    planId: route.planId,
  });

  if (!canOpen) {
    showToast(EAST_WEST_TRAIL_MAP_CLICK_BLOCKED_MESSAGE, ToastLevel.INFO);

    return;
  }

  void openEastWestTrailSection(section);
};

/** 현장 제보 위치 고르기 중인지 (F22 — 이 동안 지도 클릭은 경유점 추가·객체 선택 대신 위치를 정한다) */
const isPickingFieldReport = (): boolean => useFieldReportStore.getState().step === FieldReportComposeStep.PICKING;

/** 지도 클릭(현장 제보 위치·객체 선택·경유점 추가)과 커서 좌표·고도 표시 */
export const useMapPointerHandlers = (map: MaplibreMap | null): void => {
  useEffect(() => {
    if (!map) {
      return undefined;
    }

    let frameId: number | null = null;
    let pendingEvent: MapMouseEvent | null = null;
    const canvas = map.getCanvasContainer();

    const handleClick = (event: MapMouseEvent) => {
      if (useFlythroughStore.getState().isActive) {
        return;
      }

      // 제보 모드가 경로 작성보다 먼저 — 제보 모드 동안 경유점을 추가하지 않는다
      if (isPickingFieldReport()) {
        fieldReportService.pickLocation({ lng: event.lngLat.lng, lat: event.lngLat.lat });

        return;
      }

      if (useRouteStore.getState().isEditing) {
        addWaypointAt({ lng: event.lngLat.lng, lat: event.lngLat.lat });

        return;
      }

      const features = queryInteractive(map, event);
      const reportFeature = features.find((feature) => feature.layer.id === MapLayerId.FIELD_REPORT_CIRCLE);
      const reportClusterFeature = features.find((feature) => feature.layer.id === MapLayerId.FIELD_REPORT_CLUSTER);
      const photoFeature = features.find((feature) => feature.layer.id === MapLayerId.PHOTO_SYMBOL);
      const clusterFeature = features.find((feature) => feature.layer.id === MapLayerId.PHOTO_CLUSTER);
      const poiFeature = features.find((feature) => feature.layer.id === MapLayerId.POI_SYMBOL);
      const eastWestTrailFeature = features.find((feature) => feature.layer.id === MapLayerId.EAST_WEST_TRAIL_HIT);
      const trailFeature = features.find((feature) => feature.layer.id === MapLayerId.TRAIL_HIT);
      const network = useExploreStore.getState().network;

      // 현장 제보(F22)는 맨 위에 그려지므로 가장 먼저 본다
      if (reportFeature) {
        const id = String(reportFeature.properties.id);

        if (useFieldReportStore.getState().reports.some((report) => report.id === id)) {
          useSelectionStore.getState().select({ type: ObjectType.FIELD_REPORT, id });
          useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
        }

        return;
      }

      if (reportClusterFeature) {
        void zoomIntoCluster(map, reportClusterFeature, MapSourceId.FIELD_REPORTS);

        return;
      }

      if (photoFeature) {
        const id = String(photoFeature.properties.id);

        if (usePhotoStore.getState().photos.some((photo) => photo.id === id)) {
          useSelectionStore.getState().select({ type: ObjectType.PHOTO, id });
          useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
        }

        return;
      }

      if (clusterFeature) {
        void zoomIntoCluster(map, clusterFeature, MapSourceId.PHOTOS);

        return;
      }

      if (poiFeature) {
        const poi = network?.pois.find((candidate) => candidate.id === poiFeature.properties.id);

        if (poi) {
          useSelectionStore.getState().select({ type: POI_OBJECT_TYPE[poi.kind], id: poi.id });
          useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
        }

        return;
      }

      // 동서트레일 선(F19)은 등산로 선 위에 그려지므로 등산로보다 먼저 본다. 경로 편집 중이면 위에서 이미 끝난다
      if (eastWestTrailFeature) {
        handleEastWestTrailClick(eastWestTrailFeature);

        return;
      }

      if (trailFeature) {
        const id = String(trailFeature.properties.id);

        useSelectionStore.getState().select({ type: ObjectType.TRAIL, id });
        useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
      }
    };

    const flushPointer = () => {
      frameId = null;

      const event = pendingEvent;

      if (!event) {
        return;
      }

      const terrain = map.getTerrain();
      const rendered = terrain ? map.queryTerrainElevation(event.lngLat) : null;
      // queryTerrainElevation은 과장이 곱해진 값이므로 되돌린다
      const elevation = rendered === null ? null : rendered / (terrain?.exaggeration ?? 1);

      useMapStatusStore.getState().setCursor({ lng: event.lngLat.lng, lat: event.lngLat.lat, elevation });

      // 제보 위치 고르기·경로 작성 중에는 십자 커서
      const isPlacing = isPickingFieldReport() || useRouteStore.getState().isEditing;
      const isInteractive = !isPlacing && queryInteractive(map, event).length > 0;

      canvas.style.cursor = isPlacing ? 'crosshair' : isInteractive ? 'pointer' : '';
    };

    const handleMouseMove = (event: MapMouseEvent) => {
      pendingEvent = event;

      if (frameId === null) {
        frameId = requestAnimationFrame(flushPointer);
      }
    };

    const handleMouseOut = () => {
      pendingEvent = null;
      useMapStatusStore.getState().setCursor(null);
    };

    map.on('click', handleClick);
    map.on('mousemove', handleMouseMove);
    map.on('mouseout', handleMouseOut);

    return () => {
      map.off('click', handleClick);
      map.off('mousemove', handleMouseMove);
      map.off('mouseout', handleMouseOut);

      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }

      canvas.style.cursor = '';
    };
  }, [map]);
};
