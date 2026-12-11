import { PlanInterval } from './PlanInterval.ts';

/**
 * 요금의 기준 (부가세 포함, 원). 클라이언트는 표시용 사본(src/shared/billing/BillingPricing.ts)을 가지며
 * 두 값이 같은지 테스트(BillingParity)로 묶는다. 클라이언트가 보낸 금액은 쓰지 않는다.
 */
export const MONTHLY_PRICE = 4900;
export const YEARLY_PRICE = 49000;

const PRICES: Record<PlanInterval, number> = {
  [PlanInterval.MONTH]: MONTHLY_PRICE,
  [PlanInterval.YEAR]: YEARLY_PRICE,
};

const ORDER_NAMES: Record<PlanInterval, string> = {
  [PlanInterval.MONTH]: 'Trail Studio Plus 월 구독',
  [PlanInterval.YEAR]: 'Trail Studio Plus 연 구독',
};

/** 주기별 청구 금액(원) */
export const resolvePrice = (interval: PlanInterval): number => PRICES[interval];

/** 주기별 주문명 (포트원 orderName·빌링키 발급 issueName) */
export const resolveOrderName = (interval: PlanInterval): string => ORDER_NAMES[interval];
