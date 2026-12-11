/**
 * 포트원 카드사 값 (OpenAPI 스키마의 카드사 enum PgPromotionCardCompany — card.issuer 자체에는 enum이 없어 이 목록으로 이름을 보인다).
 * subscriptions.card_issuer_code에 포트원 card.issuer 원문이 들어간다. 목록에 없는 값은 중립 문구로 보인다.
 */
export enum PortOneCardIssuer {
  KOREA_DEVELOPMENT_BANK = 'KOREA_DEVELOPMENT_BANK',
  KFCC = 'KFCC',
  SHINHYUP = 'SHINHYUP',
  EPOST = 'EPOST',
  SAVINGS_BANK_KOREA = 'SAVINGS_BANK_KOREA',
  KAKAO_BANK = 'KAKAO_BANK',
  WOORI_CARD = 'WOORI_CARD',
  BC_CARD = 'BC_CARD',
  GWANGJU_CARD = 'GWANGJU_CARD',
  SAMSUNG_CARD = 'SAMSUNG_CARD',
  SHINHAN_CARD = 'SHINHAN_CARD',
  HYUNDAI_CARD = 'HYUNDAI_CARD',
  LOTTE_CARD = 'LOTTE_CARD',
  SUHYUP_CARD = 'SUHYUP_CARD',
  CITI_CARD = 'CITI_CARD',
  NH_CARD = 'NH_CARD',
  JEONBUK_CARD = 'JEONBUK_CARD',
  JEJU_CARD = 'JEJU_CARD',
  HANA_CARD = 'HANA_CARD',
  KOOKMIN_CARD = 'KOOKMIN_CARD',
  K_BANK = 'K_BANK',
  TOSS_BANK = 'TOSS_BANK',
  MIRAE_ASSET_SECURITIES = 'MIRAE_ASSET_SECURITIES',
}
