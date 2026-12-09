import type { ChangeEvent } from 'react';
import type { ComparePlanOption, ComparisonRowDisplay } from '@renderer/util/SlopeDisplay';
import {
  COMPARE_NONE_OPTION_TEXT,
  COMPARE_NO_PLAN_MESSAGE,
  COMPARE_SELECT_LABEL,
  COMPARISON_TABLE_HEADERS,
  ROUTE_COMPARISON_TITLE,
} from '@renderer/util/SlopeDisplay';

interface Props {
  planOptions: ComparePlanOption[];
  /** 고른 계획 id ('' = 선택 안 함) */
  comparePlanId: string;
  comparison: ComparisonRowDisplay[] | null;
  /** 고른 계획을 비교할 수 없을 때 안내 */
  message: string | null;
  onComparePlanChange: (event: ChangeEvent<HTMLSelectElement>) => void;
}

/** 경로 비교 (F29-E): 비교할 계획 선택 상자 + 표(항목 · 현재 · 비교 · 차이) */
export const RouteComparisonView = ({
  planOptions,
  comparePlanId,
  comparison,
  message,
  onComparePlanChange,
}: Props) => (
  <div className="slope-block">
    <div className="slope-block__title caps faint">{ROUTE_COMPARISON_TITLE}</div>
    {planOptions.length === 0 ? (
      <div className="faint inspector-note">{COMPARE_NO_PLAN_MESSAGE}</div>
    ) : (
      <label className="field">
        <span className="field__label caps">{COMPARE_SELECT_LABEL}</span>
        <select className="input" value={comparePlanId} onChange={onComparePlanChange}>
          <option value="">{COMPARE_NONE_OPTION_TEXT}</option>
          {planOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
    )}
    {message ? <div className="faint inspector-note">{message}</div> : null}
    {comparison ? (
      <div className="slope-table-scroll">
        <table className="data-table slope-table">
          <thead>
            <tr>
              <th>{COMPARISON_TABLE_HEADERS.metric}</th>
              <th className="align-right">{COMPARISON_TABLE_HEADERS.current}</th>
              <th className="align-right">{COMPARISON_TABLE_HEADERS.other}</th>
              <th className="align-right">{COMPARISON_TABLE_HEADERS.difference}</th>
            </tr>
          </thead>
          <tbody>
            {comparison.map((row) => (
              <tr key={row.metric}>
                <td>{row.label}</td>
                <td className="align-right num">{row.current}</td>
                <td className="align-right num">{row.other}</td>
                <td className="align-right num">{row.difference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : null}
  </div>
);
