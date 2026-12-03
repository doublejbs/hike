import { useEffect } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import { Marker } from 'maplibre-gl';
import { InspectorTab } from '@renderer/model/InspectorTab';
import { ObjectType } from '@renderer/model/ObjectType';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useSelectionStore } from '@renderer/state/SelectionStore';
import { useUiStore } from '@renderer/state/UiStore';

/** 선택한 산 정상에 객체 라벨(이름·고도) 마커를 띄운다 */
export const useSummitMarker = (map: MaplibreMap | null): void => {
  const mountain = useExploreStore((state) => state.mountain);

  useEffect(() => {
    if (!map || !mountain) {
      return undefined;
    }

    const element = document.createElement('button');
    const name = document.createElement('span');
    const elevation = document.createElement('span');

    element.type = 'button';
    element.className = 'summit-marker';
    name.className = 'summit-marker__name';
    name.textContent = mountain.name;
    elevation.className = 'summit-marker__elevation';
    elevation.textContent = mountain.elevation > 0 ? `${mountain.elevation} m` : '';
    element.append(name, elevation);
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      useSelectionStore.getState().select({ type: ObjectType.MOUNTAIN, id: mountain.id });
      useUiStore.getState().setInspectorTab(InspectorTab.OBJECT);
    });

    const marker = new Marker({ element, anchor: 'bottom', offset: [0, -6], opacityWhenCovered: '0.5' })
      .setLngLat([mountain.summit.lng, mountain.summit.lat])
      .addTo(map);

    return () => {
      marker.remove();
    };
  }, [map, mountain]);
};
