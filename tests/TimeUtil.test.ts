import { describe, expect, it } from 'vitest';
import { isValidTimeMs, MAX_TIME_MS } from '@shared/util/TimeUtil';

describe('TimeUtil', () => {
  it('JS Date 범위(±8.64e15 ms) 안의 유한한 시각만 유효하다', () => {
    expect(isValidTimeMs(0)).toBe(true);
    expect(isValidTimeMs(Date.parse('2026-06-21T00:00:00Z'))).toBe(true);
    expect(isValidTimeMs(MAX_TIME_MS)).toBe(true);
    expect(isValidTimeMs(-MAX_TIME_MS)).toBe(true);
  });

  it('범위를 벗어나거나 유한하지 않은 값은 무효다', () => {
    expect(isValidTimeMs(MAX_TIME_MS + 1)).toBe(false);
    expect(isValidTimeMs(-MAX_TIME_MS - 1)).toBe(false);
    expect(isValidTimeMs(Number.NaN)).toBe(false);
    expect(isValidTimeMs(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidTimeMs(Number.NEGATIVE_INFINITY)).toBe(false);
  });
});
