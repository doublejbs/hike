/** 위치 감시 중 오류 종류 (LocationPort.watch의 onError) — 화면 문구는 HikingDisplay가 정한다 */
export enum LocationWatchErrorKind {
  /** 위치 신호를 받지 못함 (감시는 계속된다) */
  SIGNAL_LOST = 'signal-lost',
}
