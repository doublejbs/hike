/** 사용자가 켜고 끌 수 있는 지도 레이어 그룹 */
export enum LayerId {
  /** 배경 지도 표시 여부 (저장 키는 위성영상 시절 그대로) */
  SATELLITE = 'satellite',
  /** 지명·도로명 (배경과 관계없이 겹친다) */
  PLACE_LABELS = 'place-labels',
  TERRAIN = 'terrain',
  HILLSHADE = 'hillshade',
  TRAILS = 'trails',
  /** 동서트레일 구간 선·번호 (F19) */
  EAST_WEST_TRAIL = 'east-west-trail',
  POIS = 'pois',
  PHOTOS = 'photos',
  /** 등산로 현장 제보 (F22) */
  FIELD_REPORTS = 'field-reports',
  SKY = 'sky',
  /** 장면 사실감 (가상 등산 중에만 적용) */
  TREES = 'trees',
  BUILDINGS = 'buildings',
  SCENE_LIGHTING = 'scene-lighting',
  WEATHER_EFFECT = 'weather-effect',
}
