const SUPERSEDED_MESSAGE = '새 검색이 시작되어 이전 검색을 취소했습니다.';

/**
 * 더 새로운 요청이 들어와 대기 중이던 요청을 취소했다는 오류.
 * 렌더러는 최신 요청 번호(토큰)로 이전 요청의 결과·오류를 버리므로 사용자에게 표시되지 않는다.
 */
export class SupersededRequestError extends Error {
  constructor() {
    super(SUPERSEDED_MESSAGE);
    this.name = 'SupersededRequestError';
  }
}
