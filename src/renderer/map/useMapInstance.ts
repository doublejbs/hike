import type { RefObject } from 'react';
import { useEffect, useState } from 'react';
import { Map as MaplibreMap } from 'maplibre-gl';
import { useLayerStore } from '@renderer/state/LayerStore';
import { useMapStatusStore } from '@renderer/state/MapStatusStore';
import { createBaseStyle } from './MapStyle';
import { configureMapWorker } from './MapWorker';
import { addBadgeImages, installBadgeImages } from './PoiImages';
import { registerMap } from './MapRegistry';

/** 한반도 전체가 보이는 초기 시점 */
const INITIAL_CENTER: [number, number] = [127.75, 36.2];
const INITIAL_ZOOM = 6.3;
const INITIAL_PITCH = 35;
const MAX_PITCH = 85;
/** 심볼 충돌 페이드 시간 (ms) */
const SYMBOL_FADE_DURATION_MS = 160;
const LOCAL_IDEOGRAPH_FONT = "'Apple SD Gothic Neo', 'Pretendard', 'Malgun Gothic', 'Noto Sans KR', sans-serif";

/**
 * MapLibre 인스턴스를 만들고 'load' 이후에 돌려준다.
 * StrictMode의 이중 마운트에서도 cleanup에서 인스턴스를 완전히 제거하므로 안전하다.
 */
export const useMapInstance = (containerRef: RefObject<HTMLDivElement | null>): MaplibreMap | null => {
  const [map, setMap] = useState<MaplibreMap | null>(null);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return undefined;
    }

    configureMapWorker();

    const instance = new MaplibreMap({
      container,
      style: createBaseStyle(useLayerStore.getState().exaggeration),
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      pitch: INITIAL_PITCH,
      maxPitch: MAX_PITCH,
      attributionControl: false,
      localIdeographFontFamily: LOCAL_IDEOGRAPH_FONT,
      canvasContextAttributes: { antialias: true },
      fadeDuration: SYMBOL_FADE_DURATION_MS,
    });
    const removeBadgeImages = installBadgeImages(instance);
    let isDisposed = false;

    const handleLoad = () => {
      if (isDisposed) {
        return;
      }

      // 네트워크 동기화(setData)보다 먼저 배지를 등록해야 첫 로드에 경고가 나지 않는다
      addBadgeImages(instance);
      registerMap(instance);
      setMap(instance);
      useMapStatusStore.getState().setMapReady(true);
    };

    instance.on('load', handleLoad);

    return () => {
      isDisposed = true;
      instance.off('load', handleLoad);
      removeBadgeImages();
      registerMap(null);
      useMapStatusStore.getState().setMapReady(false);
      setMap(null);
      instance.remove();
    };
  }, [containerRef]);

  return map;
};
