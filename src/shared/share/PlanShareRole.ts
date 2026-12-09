/** 공유 링크로 연 계획의 권한 (서버 ridgeline_open_shared_plan의 role 값 — 0005_PlanShares.sql, F31) */
export enum PlanShareRole {
  /** 읽기 전용 (보기 링크, 비로그인 수정 링크, 편집자 가득) */
  VIEW = 'view',
  /** 수정 가능 (수정 링크 편집자·주인) */
  EDIT = 'edit',
}
