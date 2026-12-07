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
  ROUTE = 'route',
  SELECTION = 'selection',
  TREES = 'trees',
  BUILDINGS = 'buildings',
}
