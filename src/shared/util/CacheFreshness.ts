/**
 * 캐시 항목이 읽는 쪽 maxAgeMs 기준으로 아직 유효한지 판정한다 (데스크탑 디스크 캐시·웹 IndexedDB·메모리 캐시 공용).
 * 저장 후 maxAgeMs 초과면 만료. 저장 시각이 미래(시계 변경·손상)이거나 유한하지 않으면 미스로 본다.
 */
export const isCacheEntryFresh = (savedAt: number, maxAgeMs: number, now: number): boolean => {
  const age = now - savedAt;

  return Number.isFinite(age) && age >= 0 && age <= maxAgeMs;
};
