/** 경로 탭 "탈출로" 섹션의 표시 방식 (F28-D) */
export enum EscapeSectionMode {
  /** 경로가 없거나 그래프 밖 경로(가져온 GPX·동서트레일) — 섹션을 보이지 않는다 */
  HIDDEN = 'HIDDEN',
  /** 잠긴 계정 — 잠금 뷰 */
  LOCKED = 'LOCKED',
  /** 경로 분석이 끝나기를 기다린다 */
  WAITING = 'WAITING',
  /** 하산 지점을 찾는 중 */
  LOADING = 'LOADING',
  /** 확인할 지점이 없다 (짧은 경로) */
  NO_CHECKPOINT = 'NO_CHECKPOINT',
  /** 확인 지점은 있었지만 모두 하산 지점 위(탈출 거리 0)라 표에 올릴 행이 없다 */
  ALL_AT_EXIT = 'ALL_AT_EXIT',
  /** 어느 확인 지점에서도 하산 지점에 닿지 못한다 */
  NO_EXIT = 'NO_EXIT',
  /** 표를 보인다 */
  READY = 'READY',
}
