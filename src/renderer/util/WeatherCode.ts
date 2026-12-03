import { WeatherGlyph } from '@renderer/model/WeatherGlyph';

interface WeatherCodeInfo {
  label: string;
  glyph: WeatherGlyph;
}

const CODE_TABLE: Record<number, WeatherCodeInfo> = {
  0: { label: '맑음', glyph: WeatherGlyph.CLEAR },
  1: { label: '대체로 맑음', glyph: WeatherGlyph.CLEAR },
  2: { label: '구름 조금', glyph: WeatherGlyph.PARTLY },
  3: { label: '흐림', glyph: WeatherGlyph.CLOUDY },
  45: { label: '안개', glyph: WeatherGlyph.FOG },
  48: { label: '착빙 안개', glyph: WeatherGlyph.FOG },
  51: { label: '약한 이슬비', glyph: WeatherGlyph.DRIZZLE },
  53: { label: '이슬비', glyph: WeatherGlyph.DRIZZLE },
  55: { label: '강한 이슬비', glyph: WeatherGlyph.DRIZZLE },
  56: { label: '어는 이슬비', glyph: WeatherGlyph.DRIZZLE },
  57: { label: '강한 어는 이슬비', glyph: WeatherGlyph.DRIZZLE },
  61: { label: '약한 비', glyph: WeatherGlyph.RAIN },
  63: { label: '비', glyph: WeatherGlyph.RAIN },
  65: { label: '강한 비', glyph: WeatherGlyph.RAIN },
  66: { label: '어는 비', glyph: WeatherGlyph.RAIN },
  67: { label: '강한 어는 비', glyph: WeatherGlyph.RAIN },
  71: { label: '약한 눈', glyph: WeatherGlyph.SNOW },
  73: { label: '눈', glyph: WeatherGlyph.SNOW },
  75: { label: '강한 눈', glyph: WeatherGlyph.SNOW },
  77: { label: '싸락눈', glyph: WeatherGlyph.SNOW },
  80: { label: '약한 소나기', glyph: WeatherGlyph.RAIN },
  81: { label: '소나기', glyph: WeatherGlyph.RAIN },
  82: { label: '강한 소나기', glyph: WeatherGlyph.RAIN },
  85: { label: '약한 눈 소나기', glyph: WeatherGlyph.SNOW },
  86: { label: '강한 눈 소나기', glyph: WeatherGlyph.SNOW },
  95: { label: '뇌우', glyph: WeatherGlyph.THUNDER },
  96: { label: '뇌우·우박', glyph: WeatherGlyph.THUNDER },
  99: { label: '강한 뇌우·우박', glyph: WeatherGlyph.THUNDER },
};

export const describeWeatherCode = (code: number): WeatherCodeInfo =>
  CODE_TABLE[code] ?? { label: `코드 ${code}`, glyph: WeatherGlyph.CLOUDY };
