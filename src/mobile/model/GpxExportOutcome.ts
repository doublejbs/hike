/** 계획 상세 GPX 내보내기 한 번의 결과 */
export enum GpxExportOutcome {
  SHARED = 'shared',
  CANCELLED = 'cancelled',
  FAILED = 'failed',
  /** 이미 내보내는 중이라 실행하지 않았다 (두 번 누름) */
  SKIPPED = 'skipped',
}
