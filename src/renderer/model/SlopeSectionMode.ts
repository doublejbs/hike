/** 경로 탭 "경사 분석" 섹션의 표시 방식 (F29-E) */
export enum SlopeSectionMode {
  /** 경로가 없다 — 섹션을 보이지 않는다 */
  HIDDEN = 'HIDDEN',
  /** 잠긴 계정 — 잠금 뷰 */
  LOCKED = 'LOCKED',
  /** 경로 분석(고도)이 READY가 아니다 */
  WAITING = 'WAITING',
  /** 고도를 받지 못했다 */
  NO_ELEVATION = 'NO_ELEVATION',
  /** 분포·급경사·난이도 근거·비교를 보인다 */
  READY = 'READY',
}
