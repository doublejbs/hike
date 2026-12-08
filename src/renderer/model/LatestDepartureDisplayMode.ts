/** 산행 시간표 요약의 "늦어도 출발" 표시 방식 (F27-D) */
export enum LatestDepartureDisplayMode {
  /** 계산할 수 없어 보이지 않는다 */
  HIDDEN = 'HIDDEN',
  /** "늦어도 HH:mm 출발" 시각을 보인다 */
  AVAILABLE = 'AVAILABLE',
  /** 해가 떠 있는 동안 마칠 수 없어 경고를 보인다 */
  IMPOSSIBLE = 'IMPOSSIBLE',
}
