/** Supabase 서버 함수(rpc) 이름 */
export enum CloudRpc {
  /** 이용 지표 이벤트 기록 (anon·authenticated, 0006_AppEvents.sql — F34) */
  TRACK_EVENT = 'ridgeline_track_event',
  /** 경계 상자 안의 만료되지 않은 현장 제보 (anon·authenticated, 0004_FieldReports.sql — F22) */
  LIST_FIELD_REPORTS = 'ridgeline_list_field_reports',
  /** 내 계획의 공유 상태 (authenticated, 0005_PlanShares.sql — F31) */
  GET_PLAN_SHARE = 'ridgeline_get_plan_share',
  /** 공유 링크 켜기·끄기·수정 링크 새로 만들기 (authenticated, 주인만 — 켜기는 Plus 전용) */
  SET_PLAN_SHARE = 'ridgeline_set_plan_share',
  /** 링크로 계획 열기 (anon·authenticated — 수정 링크 + 로그인이면 편집자 등록) */
  OPEN_SHARED_PLAN = 'ridgeline_open_shared_plan',
  /** 공유 계획 저장 (authenticated, 편집자·주인) */
  SAVE_SHARED_PLAN = 'ridgeline_save_shared_plan',
  /** 내가 편집자인 공유 목록 (authenticated) */
  LIST_SHARED_PLANS = 'ridgeline_list_shared_plans',
  /** 편집자에서 나가기 (authenticated) */
  LEAVE_SHARED_PLAN = 'ridgeline_leave_shared_plan',
}
