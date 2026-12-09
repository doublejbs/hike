import type { StyleSpecification } from 'maplibre-gl';
import { createBaseStyle } from '@renderer/map/MapStyle';
import { MapSourceId } from '@renderer/map/MapSourceId';

/** 스타일에서 지형을 빼므로 과장 값은 의미가 없다 (createBaseStyle 인자용 — 3D 과장은 setTerrain이 정한다) */
const FLAT_EXAGGERATION = 1;

/** 모바일에 없는 데스크탑 전용 기능의 소스 — 소스와 그 레이어를 뺀다 (탈출로 분석 F28·경사 분석 F29는 데스크탑·웹 전용) */
const DESKTOP_ONLY_SOURCE_IDS: ReadonlySet<string> = new Set([
  MapSourceId.ESCAPE_ROUTE,
  MapSourceId.STEEP_SECTIONS,
  MapSourceId.COMPARE_ROUTE,
]);

/**
 * 모바일 계획 상세 지도 스타일: 데스크탑 기본 스타일(위성 + 음영기복 + 지명 + 경로 선 스타일)에서 3D 지형만 뺀 2D 스타일.
 * 지형 소스(DEM)·하늘은 남겨 두고, 3D 보기로 바꿀 때만 setTerrain으로 지형을 켠다 (docs/MobileSpec.md 15.3).
 * 데스크탑 전용 기능(탈출로·경사 분석)의 소스·레이어는 뺀다
 */
export const createMobileMapStyle = (): StyleSpecification => {
  const style = createBaseStyle(FLAT_EXAGGERATION);

  delete style.terrain;

  for (const sourceId of DESKTOP_ONLY_SOURCE_IDS) {
    delete style.sources[sourceId];
  }

  return {
    ...style,
    layers: style.layers.filter((layer) => !('source' in layer) || !DESKTOP_ONLY_SOURCE_IDS.has(layer.source)),
  };
};
