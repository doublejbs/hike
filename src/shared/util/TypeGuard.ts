/** unknown 값을 (배열이 아닌) 객체로 좁힌다 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
