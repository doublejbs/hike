/** 현장 제보 작성 단계 (F22) */
export enum FieldReportComposeStep {
  /** 작성하지 않는 중 */
  NONE = 'none',
  /** 위치 고르는 중 — 데스크탑: 지도를 한 번 클릭, 모바일: 지도 가운데 십자선 */
  PICKING = 'picking',
  /** 작성 창(모달·시트)에서 종류·메모를 쓰는 중 */
  EDITING = 'editing',
}
