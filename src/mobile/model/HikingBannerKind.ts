/** 계획 상세(현재 위치 화면) 배너 종류 (목록 key — 문구는 거리·시각에 따라 바뀐다) */
export enum HikingBannerKind {
  /** 경로 이탈 */
  OFF_ROUTE = 'off-route',
  /** 일몰 경고·위험·지남 */
  SUNSET = 'sunset',
  /** 오프라인 — 저장한 지도를 보인다 (F32) */
  OFFLINE = 'offline',
}
