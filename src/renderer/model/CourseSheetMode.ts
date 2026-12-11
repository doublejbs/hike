/** 좁은 화면 아래 시트의 상태 (F33) */
export enum CourseSheetMode {
  /** 가상 등산 중 — 시트를 숨긴다 */
  HIDDEN = 'HIDDEN',
  /** 경로 없음 — 인기 코스 목록 */
  COURSES = 'COURSES',
  /** 경로를 연 상태 — 코스 요약과 가상 등산 버튼 */
  DETAIL = 'DETAIL',
}
