/**
 * 산행 일정의 일조 계획. sunrise·sunset·dusk는 "비교 기준 태양일"의 값이다:
 * 출발 시각이 속한 지방 태양일이며, 그날 시민 박명 종료 이후 출발이면 다음 태양일이다.
 */
export interface DaylightPlan {
  /** 모두 ISO 8601 */
  sunrise: string;
  sunset: string;
  /** 시민 박명 종료 */
  dusk: string;
  departure: string;
  /** 예상 도착(하산) 시각 */
  arrival: string;
  /** 일몰까지 남는 여유 (분). 음수면 일몰 이후 도착 */
  marginMinutes: number;
  /** 일출 전 출발 여부 */
  departsBeforeSunrise: boolean;
  /** 일몰 이후 도착 여부 */
  arrivesAfterSunset: boolean;
  /**
   * 산행 구간 [출발, 도착] 중 어느 태양일의 일출→일몰 구간에도 속하지 않는 시간 (분, 반올림).
   * 극야는 그날 낮이 없고, 백야는 태양일 전체가 낮이다.
   */
  darkMinutes: number;
  /**
   * 전 구간 야간 산행 여부: 산행 시간이 0보다 길고 낮 구간과 전혀 겹치지 않으면 true.
   * 이때 marginMinutes는 다음 일몰까지의 시간이라 안전 여유로 해석하면 안 된다.
   */
  isNightHike: boolean;
}
