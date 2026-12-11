/** 일반 객체인지 (배열·null 제외) — 요청 본문·포트원 응답·DB 행 검증 공용 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
