/** Supabase 테이블 이름 (supabase/migrations/0001_Init.sql, 구독: 0002_Subscription.sql, 베타 개방: 0003_BetaAccess.sql, 현장 제보: 0004_FieldReports.sql) */
export enum CloudTable {
  PLANS = 'plans',
  USER_SETTINGS = 'user_settings',
  FAVORITE_MOUNTAINS = 'favorite_mountains',
  RECENT_MOUNTAINS = 'recent_mountains',
  /** 구독 상태 (본인 행 select만 — 클라이언트는 쓰지 않는다) */
  SUBSCRIPTIONS = 'subscriptions',
  /** 앱 전체 설정 한 행 (베타 개방 여부 — authenticated select만) */
  APP_SETTINGS = 'app_settings',
  /** 현장 제보 (본인 행 insert·delete·select — 공개 조회는 CloudRpc.LIST_FIELD_REPORTS로만, F22) */
  FIELD_REPORTS = 'field_reports',
}
