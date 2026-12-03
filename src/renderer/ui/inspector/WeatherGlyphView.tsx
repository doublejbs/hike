import { WeatherGlyph } from '@renderer/model/WeatherGlyph';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';

const GLYPH_ICON: Record<WeatherGlyph, IconName> = {
  [WeatherGlyph.CLEAR]: IconName.W_CLEAR,
  [WeatherGlyph.PARTLY]: IconName.W_PARTLY,
  [WeatherGlyph.CLOUDY]: IconName.W_CLOUDY,
  [WeatherGlyph.FOG]: IconName.W_FOG,
  [WeatherGlyph.DRIZZLE]: IconName.W_DRIZZLE,
  [WeatherGlyph.RAIN]: IconName.W_RAIN,
  [WeatherGlyph.SNOW]: IconName.W_SNOW,
  [WeatherGlyph.THUNDER]: IconName.W_THUNDER,
};

interface Props {
  glyph: WeatherGlyph;
  size?: number;
}

export const WeatherGlyphView = ({ glyph, size = 14 }: Props) => (
  <IconView name={GLYPH_ICON[glyph]} size={size} className={`weather-glyph weather-glyph--${glyph}`} />
);
