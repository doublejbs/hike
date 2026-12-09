import type { ChangeEvent, KeyboardEvent } from 'react';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import { TimetableRowView } from './TimetableRowView';
import type { TimetableRowGroupDisplay } from './useTimetableState';

interface Props {
  groups: TimetableRowGroupDisplay[];
  overnightLockLabel: string;
  onStayChange: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onStayBlur: (index: number) => void;
  onStayKeyDown: (index: number, event: KeyboardEvent<HTMLInputElement>) => void;
  onOvernightToggle: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onOvernightTimeChange: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onOvernightLockClick: () => void;
}

const COLUMN_COUNT = 6;
const WARNING_ICON_SIZE = 11;

/**
 * 경유점별 도착·숙박·머묾(또는 다음 날 출발)·출발 시각과 누적 거리 (머묾·숙박은 중간 경유점만 입력).
 * 숙박이 있으면 일차 머리 행으로 묶는다 (F30). 좁은 패널에서는 가로로 스크롤한다
 */
export const TimetableTableView = ({
  groups,
  overnightLockLabel,
  onStayChange,
  onStayBlur,
  onStayKeyDown,
  onOvernightToggle,
  onOvernightTimeChange,
  onOvernightLockClick,
}: Props) => (
  <div className="timetable-table-scroll">
    <table className="data-table timetable-table">
      <thead>
        <tr>
          <th>경유점</th>
          <th className="align-right">도착</th>
          <th className="align-center">숙박</th>
          <th className="align-right">머묾</th>
          <th className="align-right">출발</th>
          <th className="align-right">누적</th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.day}>
          {group.header ? (
            <tr className="timetable-day">
              <th colSpan={COLUMN_COUNT} scope="rowgroup">
                <span className="num">{group.header}</span>
                {group.sunsetWarning ? (
                  <span className="timetable-day__warning" title={group.sunsetDetail ?? undefined}>
                    <IconView name={IconName.SUNSET} size={WARNING_ICON_SIZE} /> {group.sunsetWarning}
                  </span>
                ) : null}
              </th>
            </tr>
          ) : null}
          {group.rows.map((row) => (
            <TimetableRowView
              key={row.index}
              row={row}
              overnightLockLabel={overnightLockLabel}
              onStayChange={onStayChange}
              onStayBlur={onStayBlur}
              onStayKeyDown={onStayKeyDown}
              onOvernightToggle={onOvernightToggle}
              onOvernightTimeChange={onOvernightTimeChange}
              onOvernightLockClick={onOvernightLockClick}
            />
          ))}
        </tbody>
      ))}
    </table>
  </div>
);
