export interface WeatherHour {
  /** ISO 8601 (UTC) */
  time: string;
  /** 기온 (°C) */
  temperature: number;
  /** 체감 온도 (°C) */
  apparentTemperature: number;
  /** 풍속 (m/s) */
  windSpeed: number;
  /** 돌풍 (m/s) */
  windGust: number;
  /** 풍향 (°) */
  windDirection: number;
  /** 강수 확률 (%) */
  precipitationProbability: number;
  /** 강수량 (mm) */
  precipitation: number;
  /** 운량 (%) */
  cloudCover: number;
  /** WMO weather code */
  weatherCode: number;
}

export interface WeatherForecast {
  /** 예보 기준 고도 (m) */
  elevation: number;
  hours: WeatherHour[];
  /** ISO 8601 */
  fetchedAt: string;
}
