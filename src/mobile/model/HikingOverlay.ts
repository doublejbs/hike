/** 산행 화면 위에 떠 있는 창 (하나만 열린다) */
export enum HikingOverlay {
  NONE = 'none',
  /** "산행 종료" 확인 */
  END_CONFIRM = 'end-confirm',
  /** 이탈 기준 설정 시트 */
  THRESHOLD_SHEET = 'threshold-sheet',
}
