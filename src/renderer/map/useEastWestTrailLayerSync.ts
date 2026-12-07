import { useEffect } from 'react';
import type { GeoJSONSource, Map as MaplibreMap } from 'maplibre-gl';
import { LayerId } from '@renderer/model/LayerId';
import { loadEastWestTrail } from '@renderer/service/EastWestTrailLoader';
import { useEastWestTrailStore } from '@renderer/state/EastWestTrailStore';
import { useLayerStore } from '@renderer/state/LayerStore';
import { buildEastWestTrailCollection } from './FeatureBuilders';
import { MapSourceId } from './MapSourceId';

/**
 * 동서트레일 구간 선을 GeoJSON 소스로 반영한다 (F19).
 * 레이어가 켜져 있으면 지도가 준비된 뒤에 데이터를 지연 로드한다 (표시 여부는 useLayerControlSync).
 */
export const useEastWestTrailLayerSync = (map: MaplibreMap | null): void => {
  const isVisible = useLayerStore((state) => state.visibility[LayerId.EAST_WEST_TRAIL]);
  const sections = useEastWestTrailStore((state) => state.sections);

  useEffect(() => {
    // 지연 로드는 레이어가 꺼져 있는 동안만 미뤄진다. 기본값은 켜짐이라 보통은 앱 시작(지도 준비) 직후에 읽는다
    if (!map || !isVisible) {
      return;
    }

    void loadEastWestTrail();
  }, [map, isVisible]);

  useEffect(() => {
    if (!map) {
      return;
    }

    map
      .getSource<GeoJSONSource>(MapSourceId.EAST_WEST_TRAIL)
      ?.setData(buildEastWestTrailCollection(sections));
  }, [map, sections]);
};
