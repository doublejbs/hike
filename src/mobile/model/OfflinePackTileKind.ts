/** 오프라인 팩 타일 종류 (저장 폴더 이름·프로토콜 주소 첫 칸) */
export enum OfflinePackTileKind {
  /** 기본 지도 벡터 타일 (OpenFreeMap, .pbf) */
  BASE = 'base',
  /** 음영기복·지형 DEM 타일 (Terrarium, .png) */
  DEM = 'dem',
}
