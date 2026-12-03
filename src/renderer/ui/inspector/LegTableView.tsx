import type { RouteStats } from '@shared/model/RouteStats';
import { formatDistance, formatDuration } from '@renderer/util/Format';

interface Props {
  legStats: RouteStats[];
}

/** 웨이포인트 사이 구간별 거리·상승·하강·시간 */
export const LegTableView = ({ legStats }: Props) => {
  const total = legStats.reduce(
    (sum, leg) => ({
      distance: sum.distance + leg.distance,
      ascent: sum.ascent + leg.ascent,
      descent: sum.descent + leg.descent,
      duration: sum.duration + leg.durationSeconds,
    }),
    { distance: 0, ascent: 0, descent: 0, duration: 0 },
  );

  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>구간</th>
          <th className="align-right">거리</th>
          <th className="align-right">상승</th>
          <th className="align-right">하강</th>
          <th className="align-right">시간</th>
        </tr>
      </thead>
      <tbody>
        {legStats.map((leg, index) => (
          <tr key={index}>
            <td className="num">
              <span className="leg-badge">{index + 1}</span>→<span className="leg-badge">{index + 2}</span>
            </td>
            <td className="align-right num">{formatDistance(leg.distance)}</td>
            <td className="align-right num">+{Math.round(leg.ascent)}</td>
            <td className="align-right num">−{Math.round(leg.descent)}</td>
            <td className="align-right num">{formatDuration(leg.durationSeconds)}</td>
          </tr>
        ))}
      </tbody>
      {legStats.length > 1 ? (
        <tfoot>
          <tr className="data-table__total">
            <td>합계</td>
            <td className="align-right num">{formatDistance(total.distance)}</td>
            <td className="align-right num">+{Math.round(total.ascent)}</td>
            <td className="align-right num">−{Math.round(total.descent)}</td>
            <td className="align-right num">{formatDuration(total.duration)}</td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
};
