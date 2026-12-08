import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { Marker } from 'maplibre-gl';
import { useMapSearchStore } from '@renderer/state/MapSearchStore';

/** .place-marker__dot 지름 (Map.css, border-box — 테두리 포함). 마커 아래 끝에서 점 중심까지 반지름만큼 내려 점 중심을 위치에 맞춘다 */
const PLACE_MARKER_DOT_SIZE_PX = 10;

/**
 * 지도 위 지명 검색으로 고른 위치에 임시 표시(점 + 이름 라벨)를 하나 둔다.
 * DOM 마커라 지도 스타일을 다시 불러와도(setStyle) 지워지지 않는다. 다른 결과를 고르거나 검색을 지우면 바뀌거나 사라진다.
 */
export const usePlaceMarker = (map: MaplibreMap | null): void => {
  const place = useMapSearchStore((state) => state.selectedPlace);

  useEffect(() => {
    if (!map || !place) {
      return undefined;
    }

    const element = document.createElement('div');
    const label = document.createElement('span');
    const dot = document.createElement('span');

    element.className = 'place-marker';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', `검색 위치: ${place.name}`);
    label.className = 'place-marker__label';
    label.textContent = place.name;
    dot.className = 'place-marker__dot';
    element.append(label, dot);

    const marker = new Marker({ element, anchor: 'bottom', offset: [0, PLACE_MARKER_DOT_SIZE_PX / 2], opacityWhenCovered: '0.5' })
      .setLngLat([place.point.lng, place.point.lat])
      .addTo(map);

    return () => {
      marker.remove();
    };
  }, [map, place]);
};
