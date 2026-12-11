/** 이 너비(CSS px) 이하이면 좁은 화면 배치(F33)를 쓴다 */
export const COMPACT_MAX_WIDTH = 767;
export const COMPACT_MEDIA_QUERY = `(max-width: ${COMPACT_MAX_WIDTH}px)`;

/** 뷰포트 너비가 좁은 화면인지 (순수 함수 — 테스트 대상) */
export const isCompactWidth = (width: number): boolean => width <= COMPACT_MAX_WIDTH;
