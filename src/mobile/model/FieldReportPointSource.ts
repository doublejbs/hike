/** 모바일 제보 위치를 어디서 정했는지 (작성 시트 안내 문구) */
export enum FieldReportPointSource {
  /** 최근 위치 (정확도 100 m 이내) */
  LOCATION = 'location',
  /** 지도 가운데 (위치가 없거나 부정확할 때·십자선으로 고름) */
  MAP_CENTER = 'map-center',
}
