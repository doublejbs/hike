/** JS Date가 표현할 수 있는 최대 절댓값 (ms). ECMAScript 기준 ±8.64e15 */
export const MAX_TIME_MS = 8.64e15;

/** 밀리초 시각이 JS Date로 유효하게 표현되는지 (유한하고 Date 범위 안) */
export const isValidTimeMs = (timeMs: number): boolean =>
  Number.isFinite(timeMs) && Math.abs(timeMs) <= MAX_TIME_MS;
