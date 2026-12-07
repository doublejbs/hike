/** 구간 시작 경계를 정한 방식 (F19 생성 보고) */
export enum EastWestTrailBoundaryMethod {
  /** 묶음의 첫 구간 — 줄의 서쪽 끝 */
  LINE_END = 'line-end',
  /** 원본 조각 경계(이음점) */
  JUNCTION = 'junction',
  /** 공식 거리 비율 위치 */
  RATIO = 'ratio',
  /** 구간 정보의 startAnchor */
  ANCHOR = 'anchor',
}
