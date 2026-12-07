/** Android 하드웨어 뒤로 버튼을 눌렀을 때 할 일 */
export enum MobileBackAction {
  /** 산행 화면의 확인 창·설정 시트를 닫는다 */
  CLOSE_HIKING_OVERLAY = 'close-hiking-overlay',
  /** 산행 화면: "산행 종료" 확인을 띄운다 (바로 나가지 않는다) */
  CONFIRM_END_HIKE = 'confirm-end-hike',
  /** 계획 상세 → 목록 */
  CLOSE_PLAN = 'close-plan',
  /** 설정 탭 → 계획 탭 */
  SHOW_PLANS_TAB = 'show-plans-tab',
  /** 첫 화면(계획 목록): 앱을 끝낸다 */
  EXIT_APP = 'exit-app',
}
