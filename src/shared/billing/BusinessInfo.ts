/**
 * 통신판매 사업자 정보 (전자상거래법 표시 의무·결제대행사 심사 요건).
 * 소개 페이지(src/web/about/index.html)·약관 9조(src/web/public/Terms.html)와 같은 값을 유지한다.
 */
export const BUSINESS_NAME = '마그마';
export const BUSINESS_REPRESENTATIVE = '장하림';
export const BUSINESS_REGISTRATION_NUMBER = '167-58-00828';
export const MAIL_ORDER_REGISTRATION_NUMBER = '제2026-성남분당B-0915호';
export const BUSINESS_ADDRESS = '경기도 성남시 분당구 백현로 206, 410동 704호(정자동, 한솔마을)';
/** 유선 대표번호 (결제대행사 심사는 휴대폰 번호를 받지 않는다). 비어 있으면 표시하지 않는다 */
export const BUSINESS_PHONE = '031-490-6586';
export const BUSINESS_EMAIL = 'hello@magmacorp.kr';

/** 한 줄 표시용: 비어 있는 값은 뺀다 */
export const formatBusinessInfoLines = (): string[] => {
  const contact = [BUSINESS_PHONE, BUSINESS_EMAIL].filter((value) => value !== '').join(' · ');

  return [
    `상호 ${BUSINESS_NAME} · 대표 ${BUSINESS_REPRESENTATIVE} · 사업자등록번호 ${BUSINESS_REGISTRATION_NUMBER}`,
    `통신판매업 신고 ${MAIL_ORDER_REGISTRATION_NUMBER} · ${BUSINESS_ADDRESS}`,
    `고객 문의 ${contact}`,
  ];
};
