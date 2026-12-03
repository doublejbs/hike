import type { Map as MaplibreMap } from 'maplibre-gl';

let currentMap: MaplibreMap | null = null;

/** 서비스 계층(flyTo 등)에서 지도 인스턴스에 접근하기 위한 레지스트리 */
export const registerMap = (map: MaplibreMap | null): void => {
  currentMap = map;
};

export const getMap = (): MaplibreMap | null => currentMap;

/** 지도가 아직 등록되어 있는지. useMapInstance는 제거(remove) 직전에 등록을 풀므로 false면 이미 제거되었거나 제거 중이다 */
export const isMapRegistered = (map: MaplibreMap): boolean => currentMap === map;
