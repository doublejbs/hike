import { useEffect } from 'react';
import type { GeoJSONSource, MapGeoJSONFeature, MapMouseEvent, Map as MaplibreMap, PointLike } from 'maplibre-gl';
import { InspectorTab } from '@renderer/model/InspectorTab';
import { ObjectType } from '@renderer/model/ObjectType';
import { POI_OBJECT_TYPE } from '@renderer/data/ObjectCatalog';
import { addWaypointAt } from '@renderer/service/RouteService';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFlythroughStore } from '@renderer/state/FlythroughStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useUiStore } from '@renderer/state/UiStore';
import { MapLayerId } from './MapLayerId';
import { MapSourceId } from './MapSourceId';

/** 클릭 판정 여유 (px) */
const HIT_TOLERANCE = 6;
const INTERACTIVE_LAYERS = [
  MapLayerId.PHOTO_SYMBOL,
  MapLayerId.PHOTO_CLUSTER,
  MapLayerId.POI_SYMBOL,
  MapLayerId.TRAIL_HIT,
];
/** 클러스터 확대 애니메이션 시간 (ms) */
const CLUSTER_ZOOM_DURATION_MS = 700;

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

/** 클러스터를 클릭하면 펼쳐지는 줌까지 확대한다 */
const zoomIntoCluster = async (map: MaplibreMap, feature: MapGeoJSONFeature): Promise<void> => {
  const source = map.getSource<GeoJSONSource>(MapSourceId.PHOTOS);
  const clusterId = feature.properties.cluster_id;

  if (!source || typeof clusterId !== 'number' || feature.geometry.type !== 'Point') {
    return;
  }

  try {
    const zoom = await source.getClusterExpansionZoom(clusterId);
    const [lng, lat] = feature.geometry.coordinates;

    map.easeTo({ center: [lng ?? 0, lat ?? 0], zoom, duration: CLUSTER_ZOOM_DURATION_MS, essential: true });
  } catch {
    // 데이터가 갱신되어 클러스터가 사라진 경우 무시한다
  }
};

/** 지도 클릭(객체 선택·경유점 추가)과 커서 좌표·고도 표시 */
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

      if (useRouteStore.getState().isEditing) {
        addWaypointAt({ lng: event.lngLat.lng, lat: event.lngLat.lat });

        return;
      }

      const features = queryInteractive(map, event);
      const photoFeature = features.find((feature) => feature.layer.id === MapLayerId.PHOTO_SYMBOL);
      const clusterFeature = features.find((feature) => feature.layer.id === MapLayerId.PHOTO_CLUSTER);
      const poiFeature = features.find((feature) => feature.layer.id === MapLayerId.POI_SYMBOL);
      const trailFeature = features.find((feature) => feature.layer.id === MapLayerId.TRAIL_HIT);
      const network = useExploreStore.getState().network;

      if (photoFeature) {
        const id = String(photoFeature.properties.id);

        if (usePhotoStore.getState().photos.some((photo) => photo.id === id)) {
          useSelectionStore.getState().select({ type: ObjectType.PHOTO, id });
          useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
        }

        return;
      }

      if (clusterFeature) {
        void zoomIntoCluster(map, clusterFeature);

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

      const isEditing = useRouteStore.getState().isEditing;
      const isInteractive = !isEditing && queryInteractive(map, event).length > 0;

      canvas.style.cursor = isEditing ? 'crosshair' : isInteractive ? 'pointer' : '';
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
