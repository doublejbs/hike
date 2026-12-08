import type { GeoJSONSource, MapGeoJSONFeature, Map as MaplibreMap } from 'maplibre-gl';
import type { MapSourceId } from './MapSourceId';

/** 클러스터 확대 애니메이션 시간 (ms) */
const CLUSTER_ZOOM_DURATION_MS = 700;

/** 클러스터를 누르면 펼쳐지는 줌까지 확대한다 (사진·현장 제보 공용) */
export const zoomIntoCluster = async (
  map: MaplibreMap,
  feature: MapGeoJSONFeature,
  sourceId: MapSourceId,
): Promise<void> => {
  const source = map.getSource<GeoJSONSource>(sourceId);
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
