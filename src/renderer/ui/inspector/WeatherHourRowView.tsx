import type { WeatherHour } from '@shared/model/WeatherForecast';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { describeWeatherCode } from '@renderer/util/WeatherCode';
import { COLD_CAUTION_CELSIUS, PRECIP_CAUTION_PERCENT, WIND_CAUTION_MS } from './useWeatherTabState';
import { WeatherGlyphView } from './WeatherGlyphView';

interface Props {
  hour: WeatherHour;
  isInWindow: boolean;
}

export const WeatherHourRowView = ({ hour, isInWindow }: Props) => {
  const date = new Date(hour.time);
  const info = describeWeatherCode(hour.weatherCode);
  const isWindy = hour.windSpeed >= WIND_CAUTION_MS;
  const isWet = hour.precipitationProbability >= PRECIP_CAUTION_PERCENT;
  const isCold = hour.apparentTemperature <= COLD_CAUTION_CELSIUS;

  return (
    <tr className={isInWindow ? 'weather-row--window' : undefined}>
      <td className="num weather-row__time">{String(date.getHours()).padStart(2, '0')}</td>
      <td>
        <span className="weather-row__condition" title={info.label}>
          <WeatherGlyphView glyph={info.glyph} size={13} />
          <span className="weather-row__label">{info.label}</span>
        </span>
      </td>
      <td className="align-right num">
        {hour.temperature.toFixed(0)}°
        <span className={`weather-row__sub${isCold ? ' weather-row__sub--alert' : ''}`}>
          {hour.apparentTemperature.toFixed(0)}°
        </span>
      </td>
      <td className="align-right num">
        <span className="weather-row__wind">
          <IconView
            name={IconName.ARROW_UP}
            size={10}
            className="weather-row__arrow"
            style={{ transform: `rotate(${hour.windDirection + 180}deg)` }}
            title={`풍향 ${Math.round(hour.windDirection)}°`}
          />
          <span className={isWindy ? 'weather-row__alert' : undefined}>{hour.windSpeed.toFixed(1)}</span>
        </span>
        <span className="weather-row__sub">{hour.windGust.toFixed(0)}</span>
      </td>
      <td className="align-right num">
        <span className={isWet ? 'weather-row__alert' : undefined}>{Math.round(hour.precipitationProbability)}%</span>
        <span className="weather-row__sub">{hour.precipitation > 0 ? hour.precipitation.toFixed(1) : '·'}</span>
      </td>
      <td className="align-right num">
        <span className="weather-row__cloud">
          <span className="weather-row__cloud-bar" style={{ width: `${hour.cloudCover}%` }} />
        </span>
        {Math.round(hour.cloudCover)}
      </td>
    </tr>
  );
};
