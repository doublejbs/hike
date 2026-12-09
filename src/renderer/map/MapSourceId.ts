export enum MapSourceId {
  SATELLITE = 'satellite',
  /** 일반 지도·지명 벡터 타일 (OpenFreeMap, OpenMapTiles 스키마) */
  BASE_MAP = 'base-map',
  DEM_TERRAIN = 'dem-terrain',
  DEM_HILLSHADE = 'dem-hillshade',
  TRAILS = 'trails',
  /** 동서트레일 구간 선 (F19, 지연 로드) */
  EAST_WEST_TRAIL = 'east-west-trail',
  POIS = 'pois',
  PHOTOS = 'photos',
  /** 등산로 현장 제보 (F22, 클러스터) */
  FIELD_REPORTS = 'field-reports',
  ROUTE = 'route',
  SELECTION = 'selection',
  /** 고른 탈출로와 하산 지점 (F28) */
  ESCAPE_ROUTE = 'escape-route',
  /** 급경사 구간 (F29, 속성 selected) */
  STEEP_SECTIONS = 'steep-sections',
  /** 비교할 저장 계획의 경로 (F29) */
  COMPARE_ROUTE = 'compare-route',
  TREES = 'trees',
  BUILDINGS = 'buildings',
}
