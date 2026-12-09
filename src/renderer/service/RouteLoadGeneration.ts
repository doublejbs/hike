/**
 * 지도에 경로를 여는 요청의 순번 (F31). 계획 불러오기·GPX·동서트레일·산 선택(경로 비움)·공유 링크 열기가 시작할 때 올린다.
 * 늦게 도착한 공유 링크 응답이 그 사이 사용자가 연 다른 계획을 덮어쓰지 않게, 응답 뒤 자기 순번이 아직 최신인지 확인한다.
 */
let generation = 0;

/** 새 요청을 시작하고 그 순번을 돌려준다 */
export const beginRouteLoad = (): number => {
  generation += 1;

  return generation;
};

/** 그 순번 뒤로 다른 요청이 시작되지 않았는지 */
export const isLatestRouteLoad = (started: number): boolean => started === generation;
