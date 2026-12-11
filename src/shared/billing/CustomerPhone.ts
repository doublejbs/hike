/** 국내 휴대폰 번호(숫자만): 010·011·016·017·018·019 + 7~8자리 */
const MOBILE_PHONE_PATTERN = /^01[016789]\d{7,8}$/;
/** 입력에서 허용하는 구분 문자 (공백·하이픈·점) */
const SEPARATOR_PATTERN = /[\s.-]/g;

/**
 * 결제창에 넘길 구매자 휴대폰 번호를 숫자만 남겨 돌려준다. 형식이 맞지 않으면 null.
 * 일부 결제사(KG이니시스 등)는 빌링키 발급에 휴대폰 번호가 필수다. 번호는 결제창에만 넘기고 저장하지 않는다.
 */
export const normalizeCustomerPhone = (input: string): string | null => {
  const digits = input.replace(SEPARATOR_PATTERN, '');

  return MOBILE_PHONE_PATTERN.test(digits) ? digits : null;
};
