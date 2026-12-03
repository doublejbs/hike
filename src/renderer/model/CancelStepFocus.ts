/** 해지 확인 단계에 들어가거나 벗어날 때 포커스를 옮길 곳 */
export enum CancelStepFocus {
  /** 확인 단계: "계속 구독" 버튼 (실수로 해지하지 않게 안전한 쪽) */
  KEEP_BUTTON = 'KEEP_BUTTON',
  /** 확인 단계를 벗어남: "구독 해지" 버튼 */
  CANCEL_BUTTON = 'CANCEL_BUTTON',
  /** 해지 버튼이 없거나 막혔으면 대화상자 자체 */
  DIALOG = 'DIALOG',
}
