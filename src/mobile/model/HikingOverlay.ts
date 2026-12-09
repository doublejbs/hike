/** 계획 상세(현재 위치 화면) 위에 떠 있는 창 (하나만 열린다) */
export enum HikingOverlay {
  NONE = 'none',
  /** 이탈 기준 설정 시트 */
  THRESHOLD_SHEET = 'threshold-sheet',
  /** 오프라인 팩 시트 (받기 확인·다시 받기·삭제 — F32) */
  OFFLINE_PACK_SHEET = 'offline-pack-sheet',
}
