/** 입체(fill-extrusion) 광원 기준 — 스타일 스펙 light.anchor 값 */
export enum LightAnchor {
  /** 북 기준 방위 (지도를 돌려도 광원 방향 고정) */
  MAP = 'map',
  /** 화면 기준 (스타일 스펙 기본값) */
  VIEWPORT = 'viewport',
}
