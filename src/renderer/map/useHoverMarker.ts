import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { Marker } from 'maplibre-gl';
import { useRouteStore } from '@renderer/state/RouteStore';
import { useUiStore } from '@renderer/state/UiStore';
import { sampleProfileAt } from '@renderer/util/ProfileMath';

/** 고도 프로파일 호버 위치를 지도 위 마커로 보여준다 (리렌더 없이 스토어 구독) */
export const useHoverMarker = (map: MaplibreMap | null): void => {
  useEffect(() => {
    if (!map) {
      return undefined;
    }

    const element = document.createElement('div');

    element.className = 'profile-hover-marker';

    const marker = new Marker({ element });
    let isAdded = false;

    const update = (distance: number | null) => {
      const { profile, times } = useRouteStore.getState();
      const sample = distance === null ? null : sampleProfileAt(profile, times, distance);

      if (!sample) {
        if (isAdded) {
          marker.remove();
          isAdded = false;
        }

        return;
      }

      marker.setLngLat([sample.point.lng, sample.point.lat]);

      if (!isAdded) {
        marker.addTo(map);
        isAdded = true;
      }
    };

    const unsubscribe = useUiStore.subscribe((state, previous) => {
      if (state.hoverDistance !== previous.hoverDistance) {
        update(state.hoverDistance);
      }
    });

    return () => {
      unsubscribe();
      marker.remove();
    };
  }, [map]);
};
