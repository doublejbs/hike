/** 저장 계획을 비교할 수 없는 까닭 (F29-D) */
export enum RouteComparisonIssue {
  /** path 표본이 2개 미만 */
  SHORT_PATH = 'SHORT_PATH',
  /** path 고도가 모두 0 (고도를 받지 못한 채 저장됨) */
  NO_ELEVATION = 'NO_ELEVATION',
}
