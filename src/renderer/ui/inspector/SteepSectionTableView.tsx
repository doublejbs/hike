import type { MouseEvent } from 'react';
import type { SteepRowDisplay } from '@renderer/util/SlopeDisplay';
import { getSelectableRowClassName } from '@renderer/util/SelectableTable';
import { STEEP_TABLE_HEADERS } from '@renderer/util/SlopeDisplay';

interface Props {
  rows: SteepRowDisplay[];
  /** 위치 버튼으로 고르기 (클릭·Enter·Space) */
  onSelectRow: (key: number) => void;
  /** 행 클릭으로 고르기 (마우스 편의용 — 버튼 안 클릭은 무시한다) */
  onRowClick: (event: MouseEvent<HTMLTableRowElement>, key: number) => void;
}

/**
 * 급경사 구간 표 (F29-E): 위치 · 방향 · 길이 · 구간 경사(고도 변화 ÷ 길이) · 고도 변화.
 * 행 고르기는 탈출로 표와 같다 — 위치 칸의 버튼이 고르기를 맡고(aria-pressed), 행 클릭은 마우스 편의용이다
 */
export const SteepSectionTableView = ({ rows, onSelectRow, onRowClick }: Props) => (
  <div className="selectable-table-scroll">
    <table className="data-table selectable-table steep-table">
      <colgroup>
        <col />
        <col className="steep-table__col-direction" />
        <col className="steep-table__col-length" />
        <col className="steep-table__col-grade" />
        <col className="steep-table__col-change" />
      </colgroup>
      <thead>
        <tr>
          <th>{STEEP_TABLE_HEADERS.point}</th>
          <th>{STEEP_TABLE_HEADERS.direction}</th>
          <th className="align-right">{STEEP_TABLE_HEADERS.length}</th>
          <th className="align-right">{STEEP_TABLE_HEADERS.averageGrade}</th>
          <th className="align-right">{STEEP_TABLE_HEADERS.elevationChange}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          // 행 클릭은 마우스 편의용 — 키보드·스크린리더는 위치 버튼을 쓴다
          <tr
            key={row.key}
            className={getSelectableRowClassName(row.isSelected)}
            onClick={(event) => onRowClick(event, row.key)}
          >
            <td>
              <button
                type="button"
                className="selectable-table__select"
                aria-pressed={row.isSelected}
                aria-label={row.ariaLabel}
                onClick={() => onSelectRow(row.key)}
              >
                <span className="num">{row.pointLabel}</span>
              </button>
            </td>
            <td>{row.direction}</td>
            <td className="align-right num">{row.length}</td>
            <td className="align-right num" title={row.maxGradeTitle}>
              {row.averageGrade}
            </td>
            <td className="align-right num">{row.elevationChange}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
