import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { Map as MaplibreMap } from 'maplibre-gl';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import { createMobileMap, showMobileRoute } from './MobileMapSetup';

/**
 * 계획 상세 지도.
 * - 지도는 컨테이너가 마운트될 때 한 번 2D(pitch 0, 회전 없음)로 만들고, 언마운트하면 map.remove()로 제거한다
 *   (리스너도 함께 정리된다 — StrictMode 이중 마운트에서도 인스턴스가 남지 않는다).
 * - 경로 선·맞춤은 routeKey(계획 id + 수정일)가 바뀔 때만 다시 그린다 — 목록을 다시 읽어 같은 계획의 객체만 바뀌면 그대로 둔다.
 */
export const useMobilePlanMap = (
  containerRef: RefObject<HTMLDivElement | null>,
  path: ElevatedPoint[],
  routeKey: string,
): void => {
  const mapRef = useRef<MaplibreMap | null>(null);
  const isLoadedRef = useRef(false);
  const pathRef = useRef(path);

  // 최신 경로는 ref로 넘긴다 (지도 생성·load 처리가 경로 객체에 묶이지 않게)
  useEffect(() => {
    pathRef.current = path;
  });

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return undefined;
    }

    const map = createMobileMap(container, pathRef.current);

    mapRef.current = map;
    isLoadedRef.current = false;

    map.on('load', () => {
      isLoadedRef.current = true;
      showMobileRoute(map, pathRef.current, true);
    });

    return () => {
      mapRef.current = null;
      isLoadedRef.current = false;
      map.remove();
    };
  }, [containerRef]);

  // 같은 화면에서 계획 내용이 바뀌면(routeKey) 경로를 다시 그린다. 불러오기 전이면 load 처리가 최신 경로를 그린다
  useEffect(() => {
    const map = mapRef.current;

    if (map === null || !isLoadedRef.current) {
      return;
    }

    showMobileRoute(map, pathRef.current, true);
  }, [routeKey]);
};
