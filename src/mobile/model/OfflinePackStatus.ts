/** 오프라인 팩 매니페스트 상태 (docs/MobileSpec.md 17) */
export enum OfflinePackStatus {
  /** 받는 중이거나 중간에 끊겼다 — 다시 받으면 이미 있는 파일은 건너뛴다(이어 받기) */
  DOWNLOADING = 'downloading',
  /** 모두 받았다 — 지도 타일 색인에 들어간다 */
  COMPLETE = 'complete',
}
