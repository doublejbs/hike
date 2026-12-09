import type { ChangeEvent, KeyboardEvent } from 'react';
import { IconName } from '@renderer/ui/icon/IconName';
import { IconView } from '@renderer/ui/icon/IconView';
import type { TimetableRowDisplay } from './useTimetableState';

interface Props {
  row: TimetableRowDisplay;
  overnightLockLabel: string;
  onStayChange: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onStayBlur: (index: number) => void;
  onStayKeyDown: (index: number, event: KeyboardEvent<HTMLInputElement>) => void;
  onOvernightToggle: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onOvernightTimeChange: (index: number, event: ChangeEvent<HTMLInputElement>) => void;
  onOvernightLockClick: () => void;
}

const LOCK_ICON_SIZE = 11;

const badgeClassName = (row: TimetableRowDisplay): string =>
  `leg-badge${row.isStart ? ' leg-badge--start' : ''}${row.isEnd ? ' leg-badge--end' : ''}`;

/** 시간표 한 줄: 숙박 토글(또는 잠금), 머묾 입력(숙박 지점이면 다음 날 출발 시각 입력) (F27-D·F30-C) */
export const TimetableRowView = ({
  row,
  overnightLockLabel,
  onStayChange,
  onStayBlur,
  onStayKeyDown,
  onOvernightToggle,
  onOvernightTimeChange,
  onOvernightLockClick,
}: Props) => (
  <tr className={row.isOvernight ? 'timetable-row--overnight' : undefined}>
    <td>
      <span className={badgeClassName(row)}>{row.index + 1}</span>
      {row.label}
    </td>
    <td className="align-right num">{row.arrival}</td>
    <td className="align-center">
      {row.isOvernightEditable ? (
        <input
          type="checkbox"
          checked={row.isOvernight}
          aria-label={`${row.index + 1}번 ${row.label}에서 숙박`}
          onChange={(event) => onOvernightToggle(row.index, event)}
        />
      ) : null}
      {row.isOvernightLocked ? (
        <button
          type="button"
          className="timetable-lock"
          aria-label={overnightLockLabel}
          title={overnightLockLabel}
          onClick={onOvernightLockClick}
        >
          <IconView name={IconName.LOCK} size={LOCK_ICON_SIZE} />
        </button>
      ) : null}
      {!row.isOvernightEditable && !row.isOvernightLocked ? <span className="faint">—</span> : null}
    </td>
    <td className="align-right">
      {row.isOvernight ? (
        <input
          className="input timetable-input timetable-input--time num"
          type="time"
          value={row.overnightInput}
          aria-label={`${row.index + 1}번 ${row.label}에서 다음 날 출발 시각`}
          onChange={(event) => onOvernightTimeChange(row.index, event)}
        />
      ) : null}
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
      ) : null}
      {!row.isOvernight && !row.isStayEditable ? <span className="faint">—</span> : null}
    </td>
    <td className="align-right num">{row.departure}</td>
    <td className="align-right num">{row.distance}</td>
  </tr>
);
