import type { StyleSpecification } from 'maplibre-gl';
import { createBaseStyle } from '@renderer/map/MapStyle';

/** 지형을 쓰지 않으므로 과장 값은 의미가 없다 (createBaseStyle 인자용) */
const FLAT_EXAGGERATION = 1;

/**
 * 모바일 계획 상세 지도 스타일: 데스크탑 기본 스타일(위성 + 음영기복 + 지명 + 경로 선 스타일)에서 3D 지형만 뺀 2D 스타일.
 */
export const createMobileMapStyle = (): StyleSpecification => {
  const style = createBaseStyle(FLAT_EXAGGERATION);

  delete style.terrain;

  return style;
};
