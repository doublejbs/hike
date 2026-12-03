/** 나무 스프라이트 커스텀 레이어를 지도에 붙이다 예외가 났을 때 할 일 */
export enum AddLayerErrorAction {
  /** 스타일을 다시 불러오는 중(컨텍스트 복구 직후 등): style.load 뒤 다시 붙인다 */
  WAIT_FOR_STYLE = 'wait-for-style',
  /** 스타일이 이미 로드된 상태의 다른 예외: 실패로 보고해 도형 나무로 대체한다 */
  FAIL = 'fail',
}
