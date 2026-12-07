import { useRef } from 'react';
import type { ElevatedPoint } from '@shared/model/GeoPoint';
import { useMobilePlanMap } from '@mobile/map/useMobilePlanMap';

interface Props {
  path: ElevatedPoint[];
  /** 경로가 바뀌었는지 판단하는 키 (계획 id + 수정일) */
  routeKey: string;
}

/** 계획 경로를 그린 2D 지도 (상세 화면에서만 만들고 나가면 제거한다) */
export const MobilePlanMapView = ({ path, routeKey }: Props) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useMobilePlanMap(containerRef, path, routeKey);

  return <div className="m-plan-map" ref={containerRef} aria-label="계획 경로 지도" role="region" />;
};
