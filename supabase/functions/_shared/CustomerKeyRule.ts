/** customerKey(포트원 customer.id·customerId) 규칙 (클라이언트 사본: src/shared/billing/CustomerKeyRule.ts) */
const CUSTOMER_KEY_PATTERN = /^[A-Za-z0-9\-_=.@]{22,50}$/;

/** customerKey 형식: 22–50자, 영문 대소문자·숫자와 `-_=.@`만 */
export const isValidCustomerKey = (value: string): boolean =>
  typeof value === 'string' && CUSTOMER_KEY_PATTERN.test(value);
