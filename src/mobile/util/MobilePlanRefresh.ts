/** 계획 목록을 다시 읽어도 되는 최소 간격 (30초) */
export const MOBILE_PLAN_REFRESH_INTERVAL_MS = 30_000;

/**
 * 계획 목록을 지금 다시 읽어야 하는지 판단한다.
 * 한 번도 읽지 않았거나, 마지막 읽기 후 간격이 지났거나, 시계가 뒤로 간 경우(마지막 읽기 시각보다 현재가 이른 경우) true.
 */
export const shouldRefreshPlans = (lastRefreshMs: number | null, nowMs: number): boolean => {
  if (lastRefreshMs === null) {
    return true;
  }

  if (nowMs < lastRefreshMs) {
    return true;
  }

  return nowMs - lastRefreshMs >= MOBILE_PLAN_REFRESH_INTERVAL_MS;
};
