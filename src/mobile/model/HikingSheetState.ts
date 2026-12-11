/** 산행 화면 하단 시트의 높이 상태 (docs/MobileSpec.md 14.2) */
export enum HikingSheetState {
  /** 손잡이·핵심 수치 한 줄·버튼 줄만 */
  COLLAPSED = 'COLLAPSED',
  /** 전체 진행 카드(또는 계획 요약)·고도 그래프까지 */
  EXPANDED = 'EXPANDED',
}
