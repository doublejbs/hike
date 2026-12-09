/** 계획 상세 오프라인 팩 시트의 단계 */
export enum OfflinePackSheetMode {
  /** "지도 타일 약 N장을 받습니다" 확인 */
  CONFIRM_DOWNLOAD = 'confirm-download',
  /** 저장됨: 다시 받기·삭제 고르기 */
  MANAGE = 'manage',
  /** 삭제 확인 */
  CONFIRM_DELETE = 'confirm-delete',
}
