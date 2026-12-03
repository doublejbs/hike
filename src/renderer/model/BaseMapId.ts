/** 배경 지도 종류 (계정 설정에 저장하는 값이므로 문자열을 바꾸지 않는다) */
export enum BaseMapId {
  /** 위성영상 (Esri World Imagery) */
  SATELLITE = 'satellite',
  /** 일반 지도 (OpenFreeMap 벡터 타일을 앱 팔레트로 칠함) */
  STANDARD = 'standard',
}
