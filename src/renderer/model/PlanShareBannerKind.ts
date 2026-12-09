/** 공유받은 계획 배너의 종류 (F31) */
export enum PlanShareBannerKind {
  /** 보기 링크 — 읽기 전용 */
  VIEW_ONLY = 'VIEW_ONLY',
  /** 수정 링크인데 로그인하지 않음 */
  LOGIN_TO_EDIT = 'LOGIN_TO_EDIT',
  /** 수정 링크 + 로그인했지만 아직 편집자가 아님 ("수정 참여") */
  CAN_JOIN = 'CAN_JOIN',
  /** 수정 링크인데 편집자가 가득 참 */
  EDITOR_FULL = 'EDITOR_FULL',
  /** 수정 가능 */
  EDITABLE = 'EDITABLE',
}
