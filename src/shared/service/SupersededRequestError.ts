const SUPERSEDED_MESSAGE = '새 검색이 시작되어 이전 검색을 취소했습니다.';
const SUPERSEDED_NAME = 'SupersededRequestError';

/**
 * 더 새로운 요청이 들어와 대기 중이던 요청을 취소했다는 오류.
 * 렌더러는 최신 요청 번호(토큰)로 이전 요청의 결과·오류를 버리므로 사용자에게 표시되지 않는다.
 */
export class SupersededRequestError extends Error {
  constructor() {
    super(SUPERSEDED_MESSAGE);
    this.name = SUPERSEDED_NAME;
  }
}

/**
 * 밀려 취소된 요청의 오류인지. 데스크탑은 IPC를 건너며 클래스가 사라지고 메시지만 남으므로(Preload) 메시지로도 판정한다.
 * 같은 간격 제한을 쓰는 다른 화면의 검색(예: 산 탐색 패널)에 밀린 경우 렌더러 토큰으로는 알 수 없어 이 판정이 필요하다.
 */
export const isSupersededRequestError = (error: unknown): boolean =>
  error instanceof Error && (error.name === SUPERSEDED_NAME || error.message === SUPERSEDED_MESSAGE);
