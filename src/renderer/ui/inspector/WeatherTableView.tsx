import { Fragment } from 'react';
import type { WeatherHour } from '@shared/model/WeatherForecast';
import { formatDayLabel } from '@renderer/util/Format';
import { WeatherHourRowView } from './WeatherHourRowView';

interface Props {
  hours: WeatherHour[];
  isInWindow: (hour: WeatherHour) => boolean;
}

const toDayKey = (date: Date): string => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** 시간별 예보 표. 날짜가 바뀌는 곳에 구분 행을 넣는다 */
export const WeatherTableView = ({ hours, isInWindow }: Props) => (
  <table className="data-table weather-table">
    <thead>
      <tr>
        <th>시</th>
        <th>날씨</th>
        <th className="align-right">기온/체감</th>
        <th className="align-right">풍속/돌풍</th>
        <th className="align-right">강수</th>
        <th className="align-right">운량</th>
      </tr>
    </thead>
    <tbody>
      {hours.map((hour, index) => {
        const date = new Date(hour.time);
        const previous = hours[index - 1];
        const isNewDay = !previous || toDayKey(new Date(previous.time)) !== toDayKey(date);

        return (
          <Fragment key={hour.time}>
            {isNewDay ? (
              <tr className="weather-table__day">
                <td colSpan={6}>{formatDayLabel(date)}</td>
              </tr>
            ) : null}
            <WeatherHourRowView hour={hour} isInWindow={isInWindow(hour)} />
          </Fragment>
        );
      })}
    </tbody>
  </table>
);
