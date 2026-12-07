import { describe, expect, it } from 'vitest';
import { MOBILE_PLAN_REFRESH_INTERVAL_MS, shouldRefreshPlans } from '@mobile/util/MobilePlanRefresh';

describe('shouldRefreshPlans (계획 목록 재읽기 간격)', () => {
  it('한 번도 읽지 않았으면 읽는다', () => {
    expect(shouldRefreshPlans(null, 1_000_000)).toBe(true);
  });

  it('마지막 읽기 후 30초가 안 지났으면 읽지 않는다', () => {
    const lastRefreshMs = 1_000_000;

    expect(shouldRefreshPlans(lastRefreshMs, lastRefreshMs + 29_999)).toBe(false);
  });

  it('정확히 30초가 지났으면 읽는다', () => {
    const lastRefreshMs = 1_000_000;

    expect(MOBILE_PLAN_REFRESH_INTERVAL_MS).toBe(30_000);
    expect(shouldRefreshPlans(lastRefreshMs, lastRefreshMs + 30_000)).toBe(true);
  });

  it('시계가 뒤로 가면 읽는다', () => {
    const lastRefreshMs = 1_000_000;

    expect(shouldRefreshPlans(lastRefreshMs, lastRefreshMs - 5_000)).toBe(true);
  });
});
