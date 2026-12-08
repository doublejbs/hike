/** Android 하드웨어 뒤로 버튼을 눌렀을 때 할 일 */
export enum MobileBackAction {
  /** 로그인 창을 닫는다 (진행 중인 로그인 시도는 취소 — F12-A) */
  CLOSE_LOGIN_DIALOG = 'close-login-dialog',
  /** 계획 상세의 현장 제보 창을 하나 닫는다 (십자선 → 작성 시트, 작성 시트·제보 시트 → 닫기, F22) */
  CLOSE_FIELD_REPORT = 'close-field-report',
  /** 계획 상세의 이탈 기준 시트를 닫는다 */
  CLOSE_HIKING_OVERLAY = 'close-hiking-overlay',
  /** 계획 상세 → 목록 */
  CLOSE_PLAN = 'close-plan',
  /** 설정 탭 → 계획 탭 */
  SHOW_PLANS_TAB = 'show-plans-tab',
  /** 첫 화면(계획 목록): 앱을 끝낸다 */
  EXIT_APP = 'exit-app',
}
