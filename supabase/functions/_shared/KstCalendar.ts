/** KST(UTC+9, 서머타임 없음) 오프셋 */
export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** KST 벽시계 날짜·시각 구성 요소 (month는 0부터) */
export interface KstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

/** UTC 시각(ms)을 KST 벽시계 구성 요소로 */
export const toKstParts = (ms: number): KstParts => {
  const shifted = new Date(ms + KST_OFFSET_MS);

  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    millisecond: shifted.getUTCMilliseconds(),
  };
};

/** KST 벽시계 구성 요소를 UTC 시각(ms)으로 */
export const fromKstParts = (parts: KstParts): number =>
  Date.UTC(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second, parts.millisecond) -
  KST_OFFSET_MS;

/** 그 달의 일 수 (month는 0부터) */
export const getDaysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
