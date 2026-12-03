/** 사용자가 켜고 끌 수 있는 지도 레이어 그룹 */
export enum LayerId {
  SATELLITE = 'satellite',
  TERRAIN = 'terrain',
  HILLSHADE = 'hillshade',
  TRAILS = 'trails',
  POIS = 'pois',
  PHOTOS = 'photos',
  SKY = 'sky',
  /** 장면 사실감 (가상 등산 중에만 적용) */
  TREES = 'trees',
  BUILDINGS = 'buildings',
  SCENE_LIGHTING = 'scene-lighting',
  WEATHER_EFFECT = 'weather-effect',
}
