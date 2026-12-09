import type { DistributionDisplay } from '@renderer/util/SlopeDisplay';
import { DISTRIBUTION_TABLE_HEADERS, SLOPE_DISTRIBUTION_TITLE } from '@renderer/util/SlopeDisplay';

interface Props {
  distribution: DistributionDisplay;
}

/** 경사 분포 (F29-E): 구간 4색 가로 막대(폭 = 비율) + 표(구간 · 오르막 · 내리막 · 비율) */
export const SlopeDistributionView = ({ distribution }: Props) => (
  <div className="slope-block">
    <div className="slope-block__title caps faint">{SLOPE_DISTRIBUTION_TITLE}</div>
    <div className="slope-bar" role="img" aria-label={distribution.ariaLabel}>
      {distribution.rows.map((row) =>
        row.percent > 0 ? (
          <span
            key={row.band}
            className="slope-bar__part"
            style={{ width: `${row.percent}%`, background: row.color }}
          />
        ) : null,
      )}
    </div>
    <div className="slope-table-scroll">
      <table className="data-table slope-table">
        <thead>
          <tr>
            <th>{DISTRIBUTION_TABLE_HEADERS.band}</th>
            <th className="align-right">{DISTRIBUTION_TABLE_HEADERS.up}</th>
            <th className="align-right">{DISTRIBUTION_TABLE_HEADERS.down}</th>
            <th className="align-right">{DISTRIBUTION_TABLE_HEADERS.share}</th>
          </tr>
        </thead>
        <tbody>
          {distribution.rows.map((row) => (
            <tr key={row.band}>
              <td>
                <span className="slope-swatch" style={{ background: row.color }} aria-hidden="true" />
                {row.name} <span className="faint num">{row.range}</span>
              </td>
              <td className="align-right num">{row.up}</td>
              <td className="align-right num">{row.down}</td>
              <td className="align-right num">{row.percentText}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);
