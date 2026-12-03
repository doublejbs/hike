/** 구독 화면에서 진행 중인 작업 (버튼을 막고 진행 표시) */
export enum SubscriptionAction {
  /** 결제 준비(billing-prepare) → 결제창 열기 (웹) */
  SUBSCRIBE = 'SUBSCRIBE',
  /** 데스크탑: 웹 구독 화면을 브라우저로 열기 (Edge Function은 부르지 않는다) */
  OPEN_WEB = 'OPEN_WEB',
  /** 결제창에서 돌아와 구독 확정(billing-confirm) — 이 동안은 대화상자를 닫을 수 없다 */
  CONFIRM = 'CONFIRM',
  /** 해지(billing-cancel) */
  CANCEL = 'CANCEL',
  /** 해지 취소·재개(billing-resume) */
  RESUME = 'RESUME',
}
