import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { ObjectType } from '@renderer/model/ObjectType';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useFieldReportStore } from '@renderer/state/FieldReportStore';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { buildLineCollection, buildPointFeature, buildTrailEndpointFeatures, createEmptyCollection } from './FeatureBuilders';
import { MapSourceId } from './MapSourceId';

/** 인스펙터에서 선택한 객체를 지도 위에 강조한다 (등산로는 끝점 표시 포함) */
export const useSelectionHighlight = (map: MaplibreMap | null): void => {
  const selected = useSelectionStore((state) => state.selected);
  const network = useExploreStore((state) => state.network);
  const mountain = useExploreStore((state) => state.mountain);
  const waypoints = useRouteStore((state) => state.waypoints);
  const photos = usePhotoStore((state) => state.photos);
  const reports = useFieldReportStore((state) => state.reports);

  useEffect(() => {
    if (!map) {
      return;
    }

    let collection: FeatureCollection = createEmptyCollection();

    if (selected?.type === ObjectType.TRAIL) {
      const trail = network?.trails.find((candidate) => candidate.id === selected.id);

      // 강조선 양 끝에 "시작"·"끝" 표시를 함께 그린다 (F26)
      collection = trail
        ? {
            type: 'FeatureCollection',
            features: [...buildLineCollection(trail.points).features, ...buildTrailEndpointFeatures(trail.points)],
          }
        : collection;
    } else if (selected?.type === ObjectType.MOUNTAIN && mountain) {
      collection = { type: 'FeatureCollection', features: [buildPointFeature(mountain.summit)] };
    } else if (selected?.type === ObjectType.WAYPOINT) {
      const waypoint = waypoints[Number(selected.id)];

      collection = waypoint ? { type: 'FeatureCollection', features: [buildPointFeature(waypoint.point)] } : collection;
    } else if (selected?.type === ObjectType.PHOTO) {
      const photo = photos.find((candidate) => candidate.id === selected.id);

      collection = photo ? { type: 'FeatureCollection', features: [buildPointFeature(photo.point)] } : collection;
    } else if (selected?.type === ObjectType.FIELD_REPORT) {
      const report = reports.find((candidate) => candidate.id === selected.id);

      collection = report ? { type: 'FeatureCollection', features: [buildPointFeature(report.point)] } : collection;
    } else if (selected && selected.type !== ObjectType.ROUTE) {
      const poi = network?.pois.find((candidate) => candidate.id === selected.id);

      collection = poi ? { type: 'FeatureCollection', features: [buildPointFeature(poi.point)] } : collection;
    }

    map.getSource<GeoJSONSource>(MapSourceId.SELECTION)?.setData(collection);
  }, [map, selected, network, mountain, waypoints, photos, reports]);
};
