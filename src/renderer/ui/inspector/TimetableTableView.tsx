import type { ChangeEvent, KeyboardEvent } from 'react';
import type { TimetableRowDisplay } from './useTimetableState';

interface Props {
  rows: TimetableRowDisplay[];
  onStayChange: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onStayBlur: (index: number) => void;
  onStayKeyDown: (index: number, event: KeyboardEvent<HTMLInputElement>) => void;
}

const badgeClassName = (row: TimetableRowDisplay): string =>
  `leg-badge${row.isStart ? ' leg-badge--start' : ''}${row.isEnd ? ' leg-badge--end' : ''}`;

/** 경유점별 도착·머묾·출발 시각과 누적 거리 (머묾은 중간 경유점만 입력). 좁은 패널에서는 가로로 스크롤한다 */
export const TimetableTableView = ({ rows, onStayChange, onStayBlur, onStayKeyDown }: Props) => (
  <div className="timetable-table-scroll">
    <table className="data-table timetable-table">
      <thead>
        <tr>
          <th>경유점</th>
          <th className="align-right">도착</th>
          <th className="align-right">머묾</th>
          <th className="align-right">출발</th>
          <th className="align-right">누적</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.index}>
            <td>
              <span className={badgeClassName(row)}>{row.index + 1}</span>
              {row.label}
            </td>
            <td className="align-right num">{row.arrival}</td>
            <td className="align-right">
              {row.isStayEditable ? (
                <input
                  className="input timetable-input num"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={row.stayInput}
                  aria-label={`${row.index + 1}번 ${row.label}에서 머무는 분`}
                  onChange={(event) => onStayChange(row.index, event)}
                  onBlur={() => onStayBlur(row.index)}
                  onKeyDown={(event) => onStayKeyDown(row.index, event)}
                />
              ) : (
                <span className="faint">—</span>
              )}
            </td>
            <td className="align-right num">{row.departure}</td>
            <td className="align-right num">{row.distance}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
