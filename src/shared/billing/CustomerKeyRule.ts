/** customerKey(포트원 customer.customerId) 규칙 (서버 사본: supabase/functions/_shared/CustomerKeyRule.ts) */
const CUSTOMER_KEY_PATTERN = /^[A-Za-z0-9\-_=.@]{22,50}$/;

/** customerKey 형식: 22–50자, 영문 대소문자·숫자와 `-_=.@`만 */
export const isValidCustomerKey = (value: string): boolean => CUSTOMER_KEY_PATTERN.test(value);
