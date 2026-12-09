/** 계획 상세 하단 "오프라인 저장" 버튼 상태 (docs/MobileSpec.md 17.6) */
export enum OfflinePackButtonKind {
  /** Plus 잠김 (안내만, 결제 유도 없음) */
  LOCKED = 'locked',
  /** 로그인·구독 상태를 확인하는 중 */
  CHECKING = 'checking',
  /** 아직 받지 않았다 → 확인 후 받기 */
  SAVE = 'save',
  /** 받는 중 (진행률 % — 누르면 취소) */
  DOWNLOADING = 'downloading',
  /** 모두 받았다 (용량 — 누르면 다시 받기·삭제 시트) */
  SAVED = 'saved',
  /** 받다가 끊겼거나 실패했다 → 이어 받기 */
  RESUME = 'resume',
}
