/** 공유 시트 결과 */
export enum ShareFileResult {
  /** 다른 앱으로 넘기거나 파일로 저장했다 */
  SHARED = 'shared',
  /** 공유 시트에서 대상을 골랐다 (Android는 앱이 백그라운드로 갔는지로 판단해 완료를 보장하지 않는다) */
  CANCELLED = 'cancelled',
}
