import { PlanInterval } from './PlanInterval';

/**
 * 표시용 요금 (부가세 포함, 원). 금액의 기준은 서버(supabase/functions/_shared/BillingPricing.ts)이며
 * 두 값이 같은지 테스트(BillingParity)로 묶는다. 클라이언트는 금액을 서버에 보내지 않는다.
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

const WON_SUFFIX = '원';
/** 정수 원화 표시 (세 자리 쉼표, 소수 없음) */
const WON_FORMAT = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });

/** 주기별 금액(원) */
export const resolvePrice = (interval: PlanInterval): number => PRICES[interval];

/** 주기별 주문명 (웹 결제창의 빌링키 발급 이름 issueName — 서버 주문명과의 패리티 테스트가 참조) */
export const resolveOrderName = (interval: PlanInterval): string => ORDER_NAMES[interval];

/** 정수 원화를 세 자리 쉼표로 표시한다 (예: 4900 → "4,900원"). 소수는 반올림한다 */
export const formatWon = (amount: number): string => `${WON_FORMAT.format(amount)}${WON_SUFFIX}`;
