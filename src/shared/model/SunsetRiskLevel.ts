/** 도착 예상 시각과 일몰의 관계에 따른 위험 등급 */
export enum SunsetRiskLevel {
  /** 일몰 30분 전보다 먼저 도착 */
  SAFE = 'SAFE',
  /** 일몰 30분 전 ~ 일몰 사이 도착 */
  WARNING = 'WARNING',
  /** 일몰 이후 도착 */
  DANGER = 'DANGER',
  /** 이미 일몰이 지남 */
  AFTER_SUNSET = 'AFTER_SUNSET',
}
