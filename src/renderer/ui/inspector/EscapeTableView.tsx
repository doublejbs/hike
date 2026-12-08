import type { MouseEvent } from 'react';
import type { EscapeRowDisplay } from '@renderer/util/EscapeRouteDisplay';
import { ESCAPE_FARTHEST_BADGE, ESCAPE_FARTHEST_LABEL, ESCAPE_TABLE_HEADERS } from '@renderer/util/EscapeRouteDisplay';

interface Props {
  rows: EscapeRowDisplay[];
  /** 지점 버튼으로 고르기 (클릭·Enter·Space) */
  onSelectRow: (key: string) => void;
  /** 행 클릭으로 고르기 (마우스 편의용 — 버튼 안 클릭은 무시한다) */
  onRowClick: (event: MouseEvent<HTMLTableRowElement>, key: string) => void;
}

const getRowClassName = (row: EscapeRowDisplay): string =>
  `escape-table__row${row.isSelected ? ' escape-table__row--selected' : ''}`;

/**
 * 확인 지점별 탈출로 표 (F28-D): 지점 / 하산 지점 / 거리 / 하강 / 시간.
 * 지점 칸의 버튼이 고르기를 맡고(키보드·스크린리더), 행 클릭은 마우스 편의용이다.
 * 열 폭을 고정하고 긴 하산 지점 이름은 말줄임, "가장 멂" 배지는 지점 이름 아래 줄에 둔다
 */
export const EscapeTableView = ({ rows, onSelectRow, onRowClick }: Props) => (
  <div className="escape-table-scroll">
    <table className="data-table escape-table">
      <colgroup>
        <col className="escape-table__col-point" />
        <col />
        <col className="escape-table__col-distance" />
        <col className="escape-table__col-descent" />
        <col className="escape-table__col-time" />
      </colgroup>
      <thead>
        <tr>
          <th>{ESCAPE_TABLE_HEADERS.point}</th>
          <th>{ESCAPE_TABLE_HEADERS.exit}</th>
          <th className="align-right">{ESCAPE_TABLE_HEADERS.distance}</th>
          <th className="align-right">{ESCAPE_TABLE_HEADERS.descent}</th>
          <th className="align-right">{ESCAPE_TABLE_HEADERS.time}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          // 행 클릭은 마우스 편의용 — 키보드·스크린리더는 지점 버튼을 쓴다
          <tr key={row.key} className={getRowClassName(row)} onClick={(event) => onRowClick(event, row.key)}>
            <td>
              <button
                type="button"
                className="escape-table__select"
                aria-pressed={row.isSelected}
                aria-label={row.ariaLabel}
                onClick={() => onSelectRow(row.key)}
              >
                {row.waypointNumber === null ? null : <span className="leg-badge">{row.waypointNumber}</span>}
                <span className="num">{row.pointLabel}</span>
              </button>
              {row.isFarthest ? (
                <span className="chip chip--warning escape-table__farthest" title={ESCAPE_FARTHEST_LABEL}>
                  {ESCAPE_FARTHEST_BADGE}
                </span>
              ) : null}
            </td>
            <td className={row.isReachable ? undefined : 'faint'}>
              <span className="escape-table__exit" title={row.exitName}>
                {row.exitName}
              </span>
            </td>
            <td className="align-right num">{row.distance}</td>
            <td className="align-right num">{row.descent}</td>
            <td className="align-right num" title={row.timeTitle ?? undefined}>
              {row.time}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
