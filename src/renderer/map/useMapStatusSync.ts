import { useEffect } from 'react';
import type { ErrorEvent, Map as MaplibreMap } from 'maplibre-gl';
import { BaseMapId } from '@renderer/model/BaseMapId';
import { LoadState } from '@renderer/model/LoadState';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { MapSourceId } from './MapSourceId';

const EARTH_CIRCUMFERENCE_METERS = 40_075_016.686;
/** MapLibre 월드 타일 크기 512px → zoom 0에서 2^9 px */
const WORLD_TILE_EXPONENT = 9;

/** 고른 배경의 소스 (상태바 "배경" 점이 이 소스의 적재 상태를 보여 준다) */
const BASE_MAP_SOURCES: Record<BaseMapId, MapSourceId> = {
  [BaseMapId.SATELLITE]: MapSourceId.SATELLITE,
  [BaseMapId.STANDARD]: MapSourceId.BASE_MAP,
};

const readSourceState = (map: MaplibreMap, sourceId: MapSourceId, hasError: boolean): LoadState => {
  if (!map.getSource(sourceId)) {
    return LoadState.IDLE;
  }

  if (map.isSourceLoaded(sourceId)) {
    return LoadState.READY;
  }

  return hasError ? LoadState.ERROR : LoadState.LOADING;
};

/** 카메라 수치(줌·피치·방위·축척)와 타일 적재 상태를 상태바용 스토어에 반영한다 */
export const useMapStatusSync = (map: MaplibreMap | null): void => {
  useEffect(() => {
    if (!map) {
      return undefined;
    }

    let cameraFrame: number | null = null;
    let tileFrame: number | null = null;
    const errors = new Set<string>();

    const flushCamera = () => {
      cameraFrame = null;

      const zoom = map.getZoom();
      const latitude = map.getCenter().lat;
      const metersPerPixel =
        (EARTH_CIRCUMFERENCE_METERS * Math.cos((latitude * Math.PI) / 180)) / 2 ** (zoom + WORLD_TILE_EXPONENT);

      useMapStatusStore.getState().setCamera({ zoom, pitch: map.getPitch(), bearing: map.getBearing() }, metersPerPixel);
    };

    const flushTiles = () => {
      tileFrame = null;

      const baseMapSource = BASE_MAP_SOURCES[useLayerStore.getState().baseMap];
      const baseMap = readSourceState(map, baseMapSource, errors.has(baseMapSource));
      const dem = readSourceState(map, MapSourceId.DEM_TERRAIN, errors.has(MapSourceId.DEM_TERRAIN));

      if (baseMap === LoadState.READY) {
        errors.delete(baseMapSource);
      }

      if (dem === LoadState.READY) {
        errors.delete(MapSourceId.DEM_TERRAIN);
      }

      useMapStatusStore.getState().setTileStates(baseMap, dem);
    };

    const handleMove = () => {
      if (cameraFrame === null) {
        cameraFrame = requestAnimationFrame(flushCamera);
      }
    };

    const handleData = () => {
      if (tileFrame === null) {
        tileFrame = requestAnimationFrame(flushTiles);
      }
    };

    const handleError = (event: ErrorEvent) => {
      const sourceId: unknown = Reflect.get(event, 'sourceId');

      if (typeof sourceId === 'string') {
        errors.add(sourceId);
      }

      handleData();
    };

    // 배경을 바꾸면 지도 이벤트가 없어도 새 배경 소스 기준으로 다시 평가한다
    const unsubscribeLayers = useLayerStore.subscribe((state, previous) => {
      if (state.baseMap !== previous.baseMap) {
        handleData();
      }
    });

    map.on('move', handleMove);
    map.on('dataloading', handleData);
    map.on('data', handleData);
    map.on('idle', handleData);
    map.on('error', handleError);
    flushCamera();
    flushTiles();

    return () => {
      unsubscribeLayers();
      map.off('move', handleMove);
      map.off('dataloading', handleData);
      map.off('data', handleData);
      map.off('idle', handleData);
      map.off('error', handleError);

      if (cameraFrame !== null) {
        cancelAnimationFrame(cameraFrame);
      }

      if (tileFrame !== null) {
        cancelAnimationFrame(tileFrame);
      }
    };
  }, [map]);
};
