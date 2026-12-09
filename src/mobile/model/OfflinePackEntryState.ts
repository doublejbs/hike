/** 기기에 있는 오프라인 팩 하나의 상태 (매니페스트 읽기 결과) */
export enum OfflinePackEntryState {
  /** 모두 받았다 */
  COMPLETE = 'complete',
  /** 받다가 끊겼다 (이어 받기) */
  INCOMPLETE = 'incomplete',
  /** 매니페스트가 없거나 형식이 깨졌다 — 삭제만 할 수 있다 */
  CORRUPT = 'corrupt',
}
