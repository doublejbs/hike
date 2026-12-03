import { fromKstParts, getDaysInMonth, toKstParts } from './KstCalendar.ts';
import { PlanInterval } from './PlanInterval.ts';

const MONTHS_PER_INTERVAL: Record<PlanInterval, number> = {
  [PlanInterval.MONTH]: 1,
  [PlanInterval.YEAR]: 12,
};
const MONTHS_PER_YEAR = 12;

const assertValidAnchor = (anchor: Date): void => {
  if (!Number.isFinite(anchor.getTime())) {
    throw new RangeError('구독 기준 시각이 올바르지 않습니다.');
  }
};

const assertValidCycleIndex = (cycleIndex: number): void => {
  if (!Number.isSafeInteger(cycleIndex) || cycleIndex < 0) {
    throw new RangeError('주기 번호는 0 이상의 정수여야 합니다.');
  }
};

/**
 * anchor에 KST 달력 기준으로 months개월을 더한다. 그 달에 없는 날은 말일로 당기고 시·분·초·밀리초는 anchor의 KST 시각을 유지한다.
 * 직전 결과가 아니라 항상 anchor에서 더하므로 말일 당김이 누적되지 않는다 (1/31 → 2/28 → 3/31).
 */
const addKstMonths = (anchor: Date, months: number): Date => {
  const parts = toKstParts(anchor.getTime());
  const totalMonths = parts.year * MONTHS_PER_YEAR + parts.month + months;
  const year = Math.floor(totalMonths / MONTHS_PER_YEAR);
  const month = totalMonths - year * MONTHS_PER_YEAR;
  const day = Math.min(parts.day, getDaysInMonth(year, month));

  return new Date(fromKstParts({ ...parts, year, month, day }));
};

/** anchor(첫 결제 시각)에서 cycleIndex번째 주기(0이 첫 주기)의 시작 시각. cycleIndex 0이면 anchor */
export const computePeriodStart = (anchor: Date, interval: PlanInterval, cycleIndex: number): Date => {
  assertValidAnchor(anchor);
  assertValidCycleIndex(cycleIndex);

  return addKstMonths(anchor, MONTHS_PER_INTERVAL[interval] * cycleIndex);
};

/** anchor에서 cycleIndex번째 주기의 끝 시각 (= cycleIndex + 1 주기만큼 더한 시각, 이 시각부터 다음 주기) */
export const computePeriodEnd = (anchor: Date, interval: PlanInterval, cycleIndex: number): Date => {
  assertValidAnchor(anchor);
  assertValidCycleIndex(cycleIndex);

  return addKstMonths(anchor, MONTHS_PER_INTERVAL[interval] * (cycleIndex + 1));
};
