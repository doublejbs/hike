/** 구독자(Trail Studio Plus)에게만 여는 기능 */
export enum PaidFeature {
  /** 서버 계획 저장 한도 확대 (무료 FREE_PLAN_LIMIT개 → SUBSCRIBER_PLAN_LIMIT개) */
  EXTENDED_PLAN_LIMIT = 'EXTENDED_PLAN_LIMIT',
  /** 가상 등산(플라이스루) */
  FLYTHROUGH = 'FLYTHROUGH',
  /** 내보내기(GPX) */
  EXPORT = 'EXPORT',
  /** 기상·일조 분석 */
  WEATHER = 'WEATHER',
  /** 구간별 산행 시간표 (F27) */
  TIMETABLE = 'TIMETABLE',
  /** 탈출로 분석 (F28) */
  ESCAPE_ROUTE = 'ESCAPE_ROUTE',
  /** 경사·난이도 정밀 분석 (F29) */
  SLOPE_ANALYSIS = 'SLOPE_ANALYSIS',
  /** 다일 산행·종주 계획 (F30) */
  MULTI_DAY = 'MULTI_DAY',
  /** 계획 공유 링크 만들기 (F31 — 링크로 보기·수정하기는 무료) */
  PLAN_SHARE = 'PLAN_SHARE',
  /** 모바일 오프라인 지도 팩 (F32 — 서버 강제 없이 앱에서만 잠근다) */
  OFFLINE_PACK = 'OFFLINE_PACK',
}
