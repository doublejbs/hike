import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import { usePhotoStore } from '@renderer/state/PhotoStore';
import { buildPhotoCollection } from './FeatureBuilders';
import { MapSourceId } from './MapSourceId';

/** 현장 사진을 클러스터 GeoJSON 소스로 반영한다 (배지 이미지는 useMapInstance가 먼저 등록) */
export const usePhotoLayerSync = (map: MaplibreMap | null): void => {
  const photos = usePhotoStore((state) => state.photos);

  useEffect(() => {
    if (!map) {
      return;
    }

    map.getSource<GeoJSONSource>(MapSourceId.PHOTOS)?.setData(buildPhotoCollection(photos));
  }, [map, photos]);
};
