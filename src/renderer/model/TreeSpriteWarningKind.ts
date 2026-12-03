/** 나무 스프라이트 경고 사유 종류. 종류마다 세션에 한 번만 콘솔에 남긴다 */
export enum TreeSpriteWarningKind {
  /** 일부 나무의 고도 타일이 없어 그 나무만 스프라이트에서 뺐다 */
  ELEVATION_PARTIAL = 'elevation-partial',
  /** 이번 생성은 고도를 전혀 구하지 못해 도형 나무로 그린다 (일시 대체) */
  ELEVATION_UNAVAILABLE = 'elevation-unavailable',
  /** 모듈·아틀라스·three 초기화·렌더 실패로 이후 계속 도형 나무로 그린다 (영구 실패) */
  SPRITE_FAILURE = 'sprite-failure',
}
