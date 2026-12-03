/** 3D 나무를 그리는 방식 */
export enum TreeRenderMode {
  /** 실사 사진 스프라이트 빌보드 (MapLibre 커스텀 레이어 + three.js) */
  SPRITE = 'sprite',
  /** 대체 경로: fill-extrusion 도형 나무 (three 초기화·아틀라스 로드 실패 시) */
  SHAPE = 'shape',
}
